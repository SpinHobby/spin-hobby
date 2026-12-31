import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { PhotoAltTexts } from "./PhotoAltTexts";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const FRONT = "https://shop.test/front.jpg";
const BACK = "https://shop.test/back.jpg";
const EDITED = "https://shop.test/edited.jpg";
let stored: Record<string, string>;
let sent: { url: string; altText: string }[];
let refuse: string;
const flash = vi.fn();

beforeEach(() => {
  stored = { [BACK]: "The back of the box" };
  sent = [];
  refuse = "";
  flash.mockReset();
  vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { url: string; altText: string };
      sent.push(body);
      if (refuse) throw new Error(refuse);
      stored = { ...stored, [body.url]: body.altText.trim().replace(/\s+/g, " ") }; // cleaned, as the API does
    }
    return { alts: stored };
  }) as typeof api);
});
afterEach(cleanup);

const view = (urls: string[]) => <PhotoAltTexts productId="SQ/1" urls={urls} flash={flash} />;
const box = (n: number) => screen.getByLabelText<HTMLInputElement>(`Alt text of photo ${n}`);
const ready = () => waitFor(() => expect(box(1).disabled).toBe(false));
const type = (n: number, value: string) => fireEvent.change(box(n), { target: { value } });

it("shows each photo's alt text, 125 characters at most, once it has been read", async () => {
  render(view([FRONT, BACK]));
  expect(box(1).disabled).toBe(true);
  await ready();
  expect([box(1).value, box(2).value]).toEqual(["", "The back of the box"]);
  expect(box(1).maxLength).toBe(125);
  expect(vi.mocked(api).mock.calls[0]![0]).toBe("/admin/products/SQ%2F1/photo-alts");
});

it("saves the photo whose box is left, shows what was kept, and sends nothing when nothing changed", async () => {
  render(view([FRONT, BACK]));
  await ready();
  fireEvent.blur(box(2));
  type(1, " Rem  in blue ");
  fireEvent.blur(box(1));
  await waitFor(() => expect(box(1).value).toBe("Rem in blue"));
  expect(sent).toEqual([{ url: FRONT, altText: " Rem  in blue " }]);
  expect(screen.getByText(/^Saved/)).toBeTruthy();
  expect(box(2).value).toBe("The back of the box");
});

it("saves on Enter too, without sending the form it is in, and an emptied box takes the words away", async () => {
  const submit = vi.fn();
  render(<form onSubmit={submit}>{view([BACK])}</form>);
  await ready();
  type(1, "");
  expect(fireEvent.keyDown(box(1), { key: "Enter" })).toBe(false); // the key's own action is stopped
  await waitFor(() => expect(sent).toEqual([{ url: BACK, altText: "" }]));
  expect(submit).not.toHaveBeenCalled();
});

it("keeps what was typed, with the reason, when it could not be saved", async () => {
  render(view([FRONT]));
  await ready();
  refuse = "That photo does not belong to this product.";
  type(1, "Rem");
  fireEvent.blur(box(1));
  expect((await screen.findByRole("alert")).textContent).toContain(refuse);
  expect(box(1).value).toBe("Rem");
  expect(flash).toHaveBeenCalledWith(expect.stringContaining(refuse));
  refuse = "";
  fireEvent.blur(box(1));
  await waitFor(() => expect(stored[FRONT]).toBe("Rem"));
});

it("reads the words again when a photo is replaced by an edited one", async () => {
  const { rerender } = render(view([BACK]));
  await ready();
  stored = { [EDITED]: "The back of the box" };
  rerender(view([EDITED]));
  expect(box(1).disabled).toBe(true);
  await ready();
  expect(box(1).value).toBe("The back of the box");
});

it("says so when the words can't be read, and lets nobody type over them", async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error("Server unavailable"));
  render(view([BACK]));
  expect((await screen.findByRole("alert")).textContent).toContain("Server unavailable");
  expect(box(1).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(box(1).value).toBe("The back of the box"));
});
