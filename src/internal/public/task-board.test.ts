import { describe, expect, test } from "bun:test";
import { Result, Schema } from "effect";
import {
  extractResourceProviderManifest,
  ResourceProviderManifestSchema,
  validateResourceProvider,
} from "jive-abstract-resource-provider";
import * as providerModule from "../../index";
import { taskBoard } from "./task-board";

describe("task-board resources", () => {
  test("board refuses explicit create and lists everything", () => {
    const { board } = taskBoard.resourceTypes;
    expect(board.id.parse("ABC")).toEqual({ id: "abc", reach: "abc", parts: { board: "ABC" } });
    expect(board.createdIn.read({ name: "Engineering" })).toBeNull();
    expect(board.listedIn.read({})).toBe("everything");
    expect(board.idAfter(board.id.parse("ABC")!, { name: "Platform" })).toBe("unchanged");
  });

  test("task scopes ids, creation, and listing by board", () => {
    const { task } = taskBoard.resourceTypes;
    const parsed = task.id.parse("ABC/ABC-12");
    expect(parsed).toEqual({ id: "abc/abc-12", reach: "abc", parts: { board: "ABC", key: "ABC-12" } });

    const place = task.createdIn.read({ board: "ABC", title: "Ship migration" });
    expect(place).toEqual({ id: "abc", reach: "abc", parts: { board: "ABC" } });
    expect(task.createdIn.write({ board: "ignored", title: "Ship migration" }, place!)).toEqual({
      board: "ABC",
      title: "Ship migration",
    });

    const parent = task.listedIn.read({ board: "ABC" });
    expect(parent).toEqual({ id: "abc", reach: "abc", parts: { board: "ABC" } });
    expect(task.listedIn.write({ board: "ignored" }, parent as Exclude<typeof parent, null | "everything">)).toEqual({
      board: "ABC",
    });
    expect(task.idAfter(parsed!, { status: "Done" })).toBe("unchanged");
  });
});

test("extractResourceProviderManifest and validateResourceProvider accept taskBoard", () => {
  const extracted = extractResourceProviderManifest({
    packageName: "jive-resource-provider-task-board",
    entry: providerModule,
  });
  expect(Result.isSuccess(extracted)).toBe(true);
  if (Result.isFailure(extracted)) return;

  expect(extracted.success.kind).toBe("task-board");
  expect(extracted.success.exportName).toBe("taskBoard");
  expect(extracted.success.resourceTypes.map((rt) => rt.name)).toEqual(["board", "task"]);
  expect(extracted.success.resourceTypes.map((rt) => rt.module)).toEqual(["boards", "tasks"]);
  expect(extracted.success.resourceTypes[0]?.idParts).toEqual(["board"]);
  expect(extracted.success.resourceTypes[1]?.idParts).toEqual(["board", "key"]);
  expect(() =>
    Schema.decodeUnknownSync(ResourceProviderManifestSchema, { onExcessProperty: "error" })(extracted.success),
  ).not.toThrow();

  const validated = validateResourceProvider({
    provider: taskBoard,
    exportName: "taskBoard",
    packageName: "jive-resource-provider-task-board",
  });
  expect(Result.isSuccess(validated)).toBe(true);
});
