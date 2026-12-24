import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useSame } from "./useSame";

describe("useSame", () => {
  it("doesn't render forever on an object made anew in every render", () => {
    const list = [{ id: "a" }];
    let renders = 0;
    function View({ n }: { n: number }) {
      renders++;
      const kept = useSame({ list, n });
      return createElement("p", null, kept.list.length + kept.n);
    }
    expect(renderToString(createElement(View, { n: 2 }))).toBe("<p>3</p>");
    expect(renders).toBe(1);
  });
});
