import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import SessionControls from "./SessionControls";

const view = { title: "My active view" };
function render(props: Partial<ComponentProps<typeof SessionControls>>) {
  return renderToStaticMarkup(
    <SessionControls
      account="guest"
      currentSession={view}
      linked={false}
      savedRemotely={false}
      localPanelOpen={false}
      sessionCount={2}
      onOpenLocal={() => {}}
      onOpenAccount={() => {}}
      {...props}
    />,
  );
}

it("shows a single My sessions action on the picker and active views after sign-in", () => {
  for (const currentSession of [null, view]) {
    const html = render({ account: "signed-in", currentSession });
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("My sessions");
    expect(html).not.toContain("Previous sessions");
    expect(html).not.toContain(view.title);
  }
});

it("keeps local and account controls separate for guests", () => {
  const picker = render({ currentSession: null });
  expect(picker).toContain("Previous sessions");
  expect(picker).toContain("Sign in");
  const active = render({ linked: true });
  expect(active).toContain("Sessions (online)");
  expect(active).toContain(view.title);
  expect(active).toContain("Sign in");
});

it("keeps local sessions on mirrors without accounts", () => {
  const html = render({ account: "disabled" });
  expect(html).toContain(view.title);
  expect(html).not.toContain("Sign in");
  expect(html).not.toContain("My sessions");
});
