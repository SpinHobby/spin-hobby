import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AskToFind } from "./AskToFind";

afterEach(cleanup);

it("is named by the words on the button and the product", () => {
  render(<AskToFind product={{ id: "item-1", name: "Rem Figure" }} />);

  const button = screen.getByRole("button", { name: "Ask us to find one: Rem Figure" });
  expect(button.getAttribute("aria-label")).toContain(button.textContent);
});
