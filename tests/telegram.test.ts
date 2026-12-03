import { describe, expect, it } from "vitest";
import { handleUpdate, TgIo } from "../src/lib/telegram";

function fakeIo() {
  const sent: Array<{ chatId: number; text: string }> = [];
  const links: Record<string, string> = {};
  const io: TgIo = {
    send: async (chatId, text) => void sent.push({ chatId, text }),
    saveLink: async (phone, chatId) => void (links[phone] = chatId),
  };
  return { io, sent, links };
}

const msg = (extra: object) => ({ update_id: 1, message: { from: { id: 7 }, chat: { id: 7, type: "private" }, ...extra } });

describe("telegram bot", () => {
  it("asks for the phone number on /start", async () => {
    const { io, sent, links } = fakeIo();
    await handleUpdate(msg({ text: "/start" }), io);
    expect(sent).toHaveLength(1);
    expect(Object.keys(links)).toHaveLength(0);
  });

  it("links the person's own Ethiopian number", async () => {
    const { io, links } = fakeIo();
    await handleUpdate(msg({ contact: { phone_number: "251970353613", user_id: 7 } }), io);
    expect(links).toEqual({ "+251970353613": "7" });
  });

  it("refuses someone else's contact card", async () => {
    const { io, links, sent } = fakeIo();
    await handleUpdate(msg({ contact: { phone_number: "251970353613", user_id: 99 } }), io);
    expect(Object.keys(links)).toHaveLength(0);
    expect(sent[0].text).toMatch(/your own/i);
  });

  it("refuses non-Ethiopian numbers", async () => {
    const { io, links } = fakeIo();
    await handleUpdate(msg({ contact: { phone_number: "14155550123", user_id: 7 } }), io);
    expect(Object.keys(links)).toHaveLength(0);
  });

  it("ignores group chats", async () => {
    const { io, sent } = fakeIo();
    await handleUpdate({ update_id: 2, message: { from: { id: 7 }, chat: { id: -5, type: "group" }, text: "hi" } }, io);
    expect(sent).toHaveLength(0);
  });
});
