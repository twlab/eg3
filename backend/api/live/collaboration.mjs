import { digest, freshId, json, matches, now } from "../sessionStorage.mjs";
import {
  changed, decodeView, encodeView, idleTimeout, invalid, liveNow, maxBytes,
  metadata, missing, signIn, subject, tooLarge,
} from "./room.mjs";
import { isLiveTrack, isLiveUrl } from "./view.mjs";

const positive = x => Number.isSafeInteger(x) && x > 0;
const object = x => x && typeof x === "object" && !Array.isArray(x);
const only = (x, keys) => object(x) && Object.keys(x).every(k => keys.includes(k));
const forbidden = () => json(403, { error: "Permission required" });
const nameOK = (value, max) => typeof value === "string" && value.trim() &&
  value.length <= max && !/[\p{Cc}\p{Cf}<>]|:\/\//u.test(value);
const modes = {
  bigwig: ["auto", "bar", "heatmap"], bedgraph: ["auto", "bar", "heatmap"],
  bed: ["full", "density"], bigbed: ["full", "density"],
  vcf: ["auto", "full", "density"], bam: [],
};

// The roster never enters the shared snapshot. Keep the next ID separately
// so a stale operation cannot target a new track after deletion or reorder.
export function initialRoster(view) {
  const ids = view.tracks.map(t => t.id);
  if (!ids.every(positive) || new Set(ids).size !== ids.length) return null;
  const next = ids.reduce((max, n) => Math.max(max, n), 0) + 1;
  return positive(next) ? { roster: { S: "[]" }, nextTrackId: { N: String(next) } } : null;
}

function validSetting(type, key, value) {
  switch (key) {
    case "label": return nameOK(value, 120);
    case "color": return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    case "height": return Number.isInteger(value) && value >= 5 && value <= 1000;
    case "flip": return typeof value === "boolean";
    case "displayMode": return Object.hasOwn(modes, type) && modes[type].includes(value);
    default: return false;
  }
}

function validSource(url) {
  return typeof url === "string" && url.startsWith("https://") && isLiveUrl(url);
}

function validAddition(track) {
  return only(track, ["type", "name", "label", "url", "indexUrl", "options", "flip"]) &&
    isLiveTrack(track) && Object.hasOwn(modes, track.type) && nameOK(track.name, 120) &&
    (track.label === undefined || nameOK(track.label, 120)) &&
    validSource(track.url) && (!track.indexUrl || validSource(track.indexUrl)) &&
    (track.options === undefined || (object(track.options) &&
      Object.entries(track.options).every(([key, value]) => validSetting(track.type, key, value))));
}

function edit(view, input, next) {
  const { action, track, id, before, changes, viewRegion } = input;
  const { tracks } = view;
  if (action === "navigate") {
    if (!only(input, ["action", "version", "viewRegion"]) || !nameOK(viewRegion, 512)) return false;
    view.viewRegion = viewRegion;
    return true;
  }
  if (action === "add") {
    if (!only(input, ["action", "version", "track"]) || !validAddition(track) || !positive(next + 1)) return false;
    tracks.push({ ...track, id: next });
    return true;
  }
  const index = tracks.findIndex(t => t.id === id);
  if (index === -1) return false;
  if (action === "settings") {
    if (!only(input, ["action", "version", "id", "changes"]) || !object(changes) || !Object.keys(changes).length) {
      return false;
    }
    const target = tracks[index];
    for (const [key, value] of Object.entries(changes)) {
      if (!validSetting(target.type, key, value)) return false;
      if (key === "flip") target.flip = value;
      else {
        if (key === "label") target.label = value;
        target.options ??= {};
        target.options[key] = value;
      }
    }
    return true;
  }
  if (action === "move" && only(input, ["action", "version", "id", "before"])) {
    const [moved] = tracks.splice(index, 1);
    const destination = before === null ? tracks.length : tracks.findIndex(t => t.id === before);
    if (destination < 0) return false;
    tracks.splice(destination, 0, moved);
    return true;
  }
  if (action === "delete" && only(input, ["action", "version", "id"])) {
    tracks.splice(index, 1);
    return true;
  }
  return false;
}

function access(item, sub) {
  const members = JSON.parse(item.roster.S);
  const key = digest(sub);
  const self = members.find(m => m.key === key);
  const role = item.presenterSub.S === sub ? "host" : self?.role || "viewer";
  return { role, members, key, self };
}

function participant({ id, name, role }) {
  return { id, name, role };
}

function result(item, sub, since) {
  const { role, members, self } = access(item, sub);
  const data = { ...metadata(item), role };
  if (role === "host") data.participants = members.map(participant);
  if (self) data.self = participant(self);
  if ((role === "host" || role === "editor") && since !== data.version) data.view = decodeView(item);
  return json(200, data);
}

function membership(input, item, sub, { role, key, members, self }) {
  const { action, name, viewerToken, id } = input;
  if (action === "request") {
    if (!only(input, ["action", "name", "viewerToken"]) || !nameOK(name, 40) || name.includes("@")) return invalid();
    if (!matches(viewerToken, item.viewerHash.S)) return forbidden();
    if (role === "host" || self) return result(item, sub);
    if (members.length >= 12) return json(429, { error: "Participant limit reached" });
    let code;
    do { code = freshId().slice(0, 8); } while (members.some(m => m.id === code));
    members.push({ key, id: code, role: "pending", name: name.trim() });
  } else if (action === "leave") {
    if (!self) return forbidden();
    if (!only(input, ["action"])) return invalid();
    members.splice(members.indexOf(self), 1);
  } else {
    if (role !== "host") return forbidden();
    if (!only(input, ["action", "id"])) return invalid();
    const member = members.find(m => m.id === id);
    if (!member) return invalid();
    if (action === "approve") member.role = "editor";
    else members.splice(members.indexOf(member), 1);
  }
}

function apply(input, item, sub, row) {
  const { action, since, version } = input;
  const account = access(item, sub);
  if (action === "status") {
    if (account.role === "viewer") return forbidden();
    if (!only(input, ["action", "since"]) || (since !== undefined && !positive(since))) return invalid();
    return result(item, sub, since);
  }

  // The exact private roster is part of every conditional write. If the
  // host revokes an editor between our read and write, the edit cannot land.
  const time = now();
  const names = { "#roster": "roster" };
  const values = { ":host": item.presenterSub, ":members": item.roster, ":now": { N: String(time) } };
  const write = {
    ...row,
    ConditionExpression: "presenterSub = :host AND #roster = :members AND expiresAt > :now AND idleExpiresAt > :now",
    ExpressionAttributeNames: names, ExpressionAttributeValues: values,
    ReturnValues: "ALL_NEW", ReturnValuesOnConditionCheckFailure: "ALL_OLD",
  };

  if (["request", "approve", "remove", "leave"].includes(action)) {
    const response = membership(input, item, sub, account);
    if (response) return response;
    write.UpdateExpression = "SET #roster = :membersNext";
    values[":membersNext"] = { S: JSON.stringify(account.members) };
    return write;
  }

  if (account.role !== "host" && (account.role !== "editor" || action === "navigate")) return forbidden();
  if (!positive(version)) return invalid();
  if (version !== Number(item.version.N)) return changed(item);
  const view = decodeView(item);
  const next = Number(item.nextTrackId.N);
  if (!edit(view, input, next)) return invalid();
  const encoded = encodeView(view);
  if (encoded.statusCode) return encoded;

  write.ConditionExpression += " AND #v = :version";
  write.UpdateExpression = "SET #v = :next, #data = :snapshot";
  names["#v"] = "version";
  names["#data"] = "snapshot";
  values[":version"] = item.version;
  values[":next"] = { N: String(version + 1) };
  values[":snapshot"] = encoded.snapshot;
  if (action === "add") {
    write.UpdateExpression += ", nextTrackId = :track";
    values[":track"] = { N: String(next + 1) };
  }
  if (account.role === "host") {
    write.UpdateExpression += ", idleExpiresAt = :idle";
    values[":idle"] = { N: String(time + idleTimeout) };
  }
  return write;
}

export async function collaborate(event, db, row) {
  const sub = subject(event);
  if (!sub) return signIn();
  if (typeof event.body !== "string" || event.isBase64Encoded) return invalid();
  if (Buffer.byteLength(event.body) > maxBytes + 1024) return tooLarge();
  let input;
  try { input = JSON.parse(event.body); } catch { return invalid(); }
  if (!object(input) || typeof input.action !== "string") return invalid();

  let { Item } = await db.getItem({ ...row, ConsistentRead: true });
  // A roster-only change can race an unrelated edit. Reauthorize once
  // against the new roster. A stale snapshot still returns a conflict.
  for (let attempt = 0; ; attempt++) {
    if (!liveNow(Item) || !Item.roster || !Item.presenterSub) return missing();
    const op = apply(input, Item, sub, row);
    if (op.statusCode) return op;
    if (attempt > 1) return changed(Item);
    try {
      const { Attributes } = await db.updateItem(op);
      return result(Attributes, sub);
    } catch (error) {
      if (error.name !== "ConditionalCheckFailedException") throw error;
      Item = error.Item;
    }
  }
}
