// Liveness only. Never inspect request data or touch either store here.
export async function handler() {
  return {
    statusCode: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
    body: JSON.stringify({ status: "ok" }),
  };
}
