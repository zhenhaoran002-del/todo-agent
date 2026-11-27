import type { ChatMessage } from "../shared/chat.ts";
import { createJsonTaskStore, type TaskStore } from "./task-store.ts";
import { join } from "node:path";

export type { ChatMessage } from "../shared/chat.ts";

// ---------- 意图解析 ----------
type Intent =
  | { kind: "add"; title: string }
  | { kind: "list" }
  | { kind: "complete"; keyword: string }
  | { kind: "delete"; keyword: string }
  | { kind: "help" };

const ADD = /(?:帮我|麻烦|请)?(?:再)?(?:记(?:一下|下|一条|一笔|个)?|添加|新增|加一个|加一条|提醒我)[：:，,\s]*(.+)/;
const LIST = /(?:有哪些|有什么|看看|列一下|列出|显示|清单|待办|任务列表|还有什么)/;
const DEL = /(.*?)(?:这条|那条|这)|(?:删掉|删除|去掉|移除)/;
const DONE_SUFFIX = /(?:做好了|做完了|弄好了|搞定了|完成了|买好了|洗好了|办好了|交完了|打完了|完了|好了)/;

const NOISE = ["帮我", "麻烦", "请", "一下", "这条", "那条", "吧", "呢", "呗", "了", "已经", "我"];

function strip(text: string): string {
  let t = (text ?? "").trim().replace(/[。，,.!！?？:：;；"'“”‘’]/g, "");
  for (const n of NOISE) t = t.split(n).join("");
  return t.trim();
}

export function parse(text: string): Intent {
  const raw = (text ?? "").trim();
  if (!raw) return { kind: "help" };

  // 删除优先：句子里出现 删掉/删除/去掉/移除
  if (/(删掉|删除|去掉|移除)/.test(raw)) {
    const cleaned = raw
      .replace(/(这条|那条|这|那)/g, "")
      .replace(/(删掉|删除|去掉|移除)(吧|了|它)?/g, "")
      .replace(/[。，,.!！?？]/g, "");
    const kw = strip(cleaned);
    return { kind: "delete", keyword: kw };
  }

  // 完成：以「…好了 / …完了」收尾
  if (DONE_SUFFIX.test(raw)) {
    const kw = strip(raw.replace(DONE_SUFFIX, ""));
    if (kw) return { kind: "complete", keyword: kw };
  }

  // 列表
  if (LIST.test(raw) && !ADD.test(raw)) return { kind: "list" };

  // 新增
  const addMatch = raw.match(ADD);
  if (addMatch?.[1]) {
    const title = addMatch[1].replace(/[。，,.!！?？]/g, "").trim();
    if (title) return { kind: "add", title };
  }

  // 兜底：短陈述句当作新增，避免答非所问
  if (raw.length <= 20 && !/[?？]$/.test(raw) && !LIST.test(raw)) {
    return { kind: "add", title: raw };
  }
  return { kind: "help" };
}

// ---------- 匹配 ----------
function matchTasks(tasks: { id: string; title: string; done: boolean }[], keyword: string) {
  const kw = keyword.trim();
  if (!kw) return [];
  const undone = tasks.filter((t) => !t.done);
  const strict = undone.filter((t) => t.title.includes(kw) || kw.includes(t.title));
  return strict.length > 0 ? strict : undone.filter((t) => t.title.includes(kw.slice(0, 2)));
}

function formatList(tasks: { title: string; done: boolean }[]): string {
  if (tasks.length === 0) return "清单是空的，先记一件事吧。";
  const todo = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const lines: string[] = [];
  if (todo.length) {
    lines.push("待办 " + todo.length + " 项：");
    todo.forEach((t, i) => lines.push("  " + (i + 1) + ". " + t.title + "（未完成）"));
  }
  if (done.length) {
    lines.push("已完成 " + done.length + " 项：");
    done.forEach((t, i) => lines.push("  " + (i + 1) + ". " + t.title + "（已完成）"));
  }
  return lines.join("\n");
}

// ---------- 主逻辑 ----------
export function createReply(tasks: TaskStore) {
  return async function reply(messages: ChatMessage[]): Promise<string> {
    const last = [...messages].reverse().find((m) => m.role === "user");
    if (!last) return "你想让我帮你记点什么？";

    const intent = parse(last.content);
    const all = tasks.list();

    switch (intent.kind) {
      case "add": {
        const created = tasks.create(intent.title.slice(0, 200));
        return "好的，已加入清单：" + created.title + "。现在共 " + (all.length + 1) + " 项。";
      }
      case "list":
        return formatList(all);
      case "complete": {
        const matched = matchTasks(all, intent.keyword);
        if (matched.length === 0) {
          return "清单里没找到「" + intent.keyword + "」，要我把它记成一条新任务吗？";
        }
        if (matched.length > 1) {
          return (
            "匹配到多条：" +
            matched.map((t) => "「" + t.title + "」").join("、") +
            "，你指的是哪一条？"
          );
        }
        tasks.update(matched[0].id, { done: true });
        const left = tasks.list().filter((t) => !t.done).length;
        return "好的，「" + matched[0].title + "」已标记完成。" + (left ? "还剩 " + left + " 项待办。" : "清单全部完成了。");
      }
      case "delete": {
        const matched = matchTasks(all, intent.keyword);
        if (matched.length === 0) return "清单里没有「" + intent.keyword + "」这条。";
        if (matched.length > 1) {
          return "匹配到多条：" + matched.map((t) => "「" + t.title + "」").join("、") + "，你要删哪一条？";
        }
        tasks.remove(matched[0].id);
        return "已删除「" + matched[0].title + "」。";
      }
      default:
        return "我可以帮你做三件事：记一件事（帮我记一下买牛奶）、标记完成（牛奶买好了）、查看或删除（我有哪些任务 / 取快递删掉）。";
    }
  };
}

const defaultStore = createJsonTaskStore(join("data", "tasks.json"));
export const reply = createReply(defaultStore);
