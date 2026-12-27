import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AssistantName, NameProvider } from "./Name";
import { JarvisFace } from "./JarvisFace";

it("uses one label for the dashboard and the speaking face, with original defaults", () => {
  const render = (name: string | null | undefined) => renderToStaticMarkup(
    <NameProvider name={name}>
      <AssistantName fallback="JARVIS" />
      <JarvisFace mood="speaking" />
    </NameProvider>,
  );
  expect(render("Луна").match(/Луна/g)).toHaveLength(2);
  expect(render(null)).toContain("JARVIS");
  expect(render(undefined)).toContain("Джарвіс");
  expect(render("Луна")).toContain("говорить");
});
