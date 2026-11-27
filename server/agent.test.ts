import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createReply } from "./agent.ts";
import { createJsonTaskStore } from "./task-store.ts";

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "agent-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createJsonTaskStore(join(dir, "tasks.json"));
  const reply = createReply(store);
  const say = async (content: string) => reply([{ role: "user", content }]);
  return { store, say };
}

test("README 里的六轮验收对话全部通过", async (t) => {
  const { store, say } = await setup(t);

  let r = await say("帮我记一下买牛奶");
  assert.match(r, /买牛奶/);
  assert.equal(store.list().length, 1);

  r = await say("再记一条取快递");
  assert.match(r, /取快递/);
  assert.equal(store.list().length, 2);

  r = await say("我有哪些任务？");
  assert.match(r, /买牛奶/);
  assert.match(r, /取快递/);

  r = await say("牛奶买好了");
  assert.match(r, /买牛奶/);
  const milk = store.list().find((x) => x.title.includes("牛奶"));
  assert.equal(milk?.done, true);
  const pickup = store.list().find((x) => x.title.includes("取快递"));
  assert.equal(pickup?.done, false);

  r = await say("取快递这条删掉吧");
  assert.match(r, /删除/);
  assert.equal(store.list().length, 1);

  r = await say("再给我看看清单");
  assert.match(r, /买牛奶/);
  assert.doesNotMatch(r.split("已完成")[0], /取快递/);
});

test("标记完成时关键词是标题的一部分也能匹配", async (t) => {
  const { store, say } = await setup(t);
  await say("帮我记一下给妈妈打电话");
  await say("电话打完了");
  assert.equal(store.list()[0].done, true);
});

test("找不到对应任务时不臆造，而是提示", async (t) => {
  const { store, say } = await setup(t);
  const r = await say("碗洗好了");
  assert.match(r, /没找到/);
  assert.equal(store.list().length, 0);
});

test("删除不存在的任务会有明确提示", async (t) => {
  const { store, say } = await setup(t);
  const r = await say("机票删掉");
  assert.match(r, /没有/);
  assert.equal(store.list().length, 0);
});

test("同名任务匹配到多条时反问，不擅自挑一条", async (t) => {
  const { store, say } = await setup(t);
  await say("帮我记一下洗衣服");
  await say("帮我记一下收衣服");
  const r = await say("衣服好了");
  assert.match(r, /哪一条/);
  assert.equal(store.list().filter((x) => x.done).length, 0);
});

test("空对话与无意义输入有兜底回复", async (t) => {
  const { say } = await setup(t);
  const r = await say("？？？");
  assert.ok(r.length > 0);
});
