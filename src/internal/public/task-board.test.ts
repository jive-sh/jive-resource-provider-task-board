import { describe, expect, test } from "bun:test";
import { Option, Result, Schema } from "effect";
import { extractResourceProviderManifest, ResourceProviderManifestSchema, validateResourceProvider } from "jive-abstract-resource-provider";
import * as providerModule from "../../index";
import { taskBoard } from "./task-board";

/** What a listing under a parent is decided on. */
const placeListed = <Place extends object>(listed: Place | "everything"): Place =>
  listed === "everything" ? expect.unreachable("the type is listed under a parent") : listed;

const abc = { id: "abc", reach: "abc", parts: { board: "ABC" } };
const abc12 = { id: "abc/abc-12", reach: "abc", parts: { board: "ABC", key: "ABC-12" } };

describe("task-board resources", () => {
  test("board refuses explicit create and lists everything", () => {
    const { board } = taskBoard.resourceTypes;
    expect(board.id.parseId("ABC")).toEqual(Option.some(abc));
    expect(board.createdIn.readId({ name: "Engineering" })).toEqual(Option.none());
    expect(board.listedIn).toBe("everything");
    expect(board.idAfterChanges(abc, { name: "Platform" })).toBe("unchanged");
  });

  test("task scopes ids, creation, and listing by board", () => {
    const { task } = taskBoard.resourceTypes;
    expect(task.id.parseId("ABC/ABC-12")).toEqual(Option.some(abc12));

    expect(task.createdIn.readId({ board: "ABC", title: "Ship migration" })).toEqual(Option.some(abc));
    expect(task.createdIn.write({ board: "ignored", title: "Ship migration" }, abc)).toEqual({ board: "ABC", title: "Ship migration" });

    const listedIn = placeListed(task.listedIn);
    expect(listedIn.readId({ board: "ABC" })).toEqual(Option.some(abc));
    expect(listedIn.write({ board: "ignored" }, abc)).toEqual({ board: "ABC" });
    expect(task.idAfterChanges(abc12, { status: "Done" })).toBe("unchanged");
  });
});

test("extractResourceProviderManifest and validateResourceProvider accept taskBoard", () => {
  const source = { packageName: "jive-resource-provider-task-board", maybeConfiguredKind: Option.none() };
  const manifest = Result.getOrThrow(extractResourceProviderManifest({ ...source, entry: providerModule }));

  expect(manifest.kind).toBe("task-board");
  expect(manifest.exportName).toBe("taskBoard");
  expect(manifest.resourceTypes.map(({ name, module, idParts }) => ({ name, module, idParts }))).toEqual([
    { name: "board", module: "boards", idParts: Option.some(["board"]) },
    { name: "task", module: "tasks", idParts: Option.some(["board", "key"]) },
  ]);
  const published = Schema.encodeSync(ResourceProviderManifestSchema)(manifest);
  expect(Schema.decodeUnknownSync(ResourceProviderManifestSchema, { onExcessProperty: "error" })(published)).toEqual(manifest);
  expect(manifest.resourceTypes.map(({ name, permissionCapabilities }) => ({ name, permissionCapabilities }))).toEqual([
    { name: "board", permissionCapabilities: Option.some(taskBoard.resourceTypes.board.permissionCapabilities) },
    { name: "task", permissionCapabilities: Option.some(taskBoard.resourceTypes.task.permissionCapabilities) },
  ]);
  expect(published.resourceTypes.map((type) => ({ name: type.name, permissionCapabilities: Option.fromUndefinedOr(type.permissionCapabilities) }))).toEqual([
    { name: "board", permissionCapabilities: Option.some(taskBoard.resourceTypes.board.permissionCapabilities) },
    { name: "task", permissionCapabilities: Option.some(taskBoard.resourceTypes.task.permissionCapabilities) },
  ]);

  const validated = validateResourceProvider({ ...source, provider: taskBoard, exportName: "taskBoard" });
  expect(Result.getOrThrow(validated)).toEqual(manifest);
});

describe("what a grant on a board or a task is checked against", () => {
  const { board, task } = taskBoard.resourceTypes;

  test("the parts of an id give the same id back", () => {
    expect(board.id.fromParts(abc.parts)).toEqual(Option.some(abc));
    expect(task.id.fromParts(abc12.parts)).toEqual(Option.some(abc12));
  });

  test("an id no board or task can have is refused", () => {
    for (const text of ["", "*", "..", "ABC/ABC-12", "A C", "A.C", "ABC/"]) expect(board.id.parseId(text)).toEqual(Option.none());
    for (const text of ["", "*", "ABC", "ABC/*", "ABC/..", "ABC/", "/ABC-12", "ABC/ABC-12/x", "ABC/ABC 12"]) {
      expect(task.id.parseId(text)).toEqual(Option.none());
    }
  });

  test("no board is created or listed under another: the host gives a board its key", () => {
    expect(board.createdIn.id).toBe(board.id);
    expect(board.createdIn.readId({ name: "ABC" })).toEqual(Option.none());
    expect(board.createdIn.write({ name: "Engineering" }, abc)).toEqual({ name: "Engineering" });
  });

  test("a task is created in, and tasks are listed under, the board that was checked", () => {
    const { createdIn } = task;
    const listedIn = placeListed(task.listedIn);
    expect(createdIn.id).toBe(board.id);
    expect(listedIn.id).toBe(board.id);
    for (const name of ["", "*", "..", "ABC/ABC-12", "A C"]) {
      expect(createdIn.readId({ board: name, title: "Ship it" })).toEqual(Option.none());
      expect(listedIn.readId({ board: name })).toEqual(Option.none());
    }
    expect(createdIn.write({ board: "other", title: "Ship it", description: "Now" }, abc)).toEqual({ board: "ABC", title: "Ship it", description: "Now" });
  });

  test("reading needs read, and every change needs write", () => {
    const requires = { create: "write", get: "read", list: "read", update: "write", remove: "write" } as const;
    for (const { permissions, requires: needed, operations } of [board, task]) {
      expect(permissions).toEqual(["read", "write"]);
      expect(needed).toEqual(requires);
      expect(operations).toEqual({});
    }
  });

  test("every resource type declares non-empty permissionCapabilities covering all of its permissions", () => {
    for (const resourceType of Object.values(taskBoard.resourceTypes)) {
      const capabilities: Readonly<Record<string, ReadonlyArray<string>>> = resourceType.permissionCapabilities;
      const entries = Object.entries(capabilities);
      expect(entries.map(([permission]) => permission)).toEqual([...resourceType.permissions]);
      for (const [, bullets] of entries) {
        expect(bullets.length).toBeGreaterThan(0);
        for (const bullet of bullets) expect(bullet.trim().length).toBeGreaterThan(0);
      }
    }

    expect(board.permissionCapabilities).toEqual({
      read: ["Read board details", "List boards"],
      write: ["Rename boards", "Delete boards"],
    });
    expect(task.permissionCapabilities).toEqual({
      read: ["Read task details, status, and assignee", "List tasks on a board"],
      write: ["Create tasks on a board", "Update task titles, descriptions, and statuses", "Delete tasks"],
    });
  });
});
