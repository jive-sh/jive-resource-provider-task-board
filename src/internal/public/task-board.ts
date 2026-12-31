import { v } from "convex/values";
import { Option } from "effect";
import { defineResourceProvider, defineResourceType, segmentedId, type ComponentName, type ProviderComponentApi } from "jive-abstract-resource-provider";

const BOARD = /^[A-Za-z0-9_-]+$/;
const boardId = segmentedId({ parts: [{ name: "board", allowed: BOARD }], ignoresCase: true, reach: "board" });
const taskId = segmentedId({
  parts: [
    { name: "board", allowed: BOARD },
    { name: "key", allowed: /^[A-Za-z0-9_-]+$/ },
  ],
  ignoresCase: true,
  reach: "board",
});

/** A task's id is "<board>/<the board's own key>"; a board's id is the board's key. */

/** A task board: the boards a system holds and the tasks on each. */
export const taskBoard = defineResourceProvider({
  kind: "task-board",
  resourceTypes: {
    board: defineResourceType({
      module: "boards",
      label: "Boards",
      description: "Boards that hold tasks",
      spec: v.object({ name: v.string() }),
      resource: v.object({ id: v.string(), name: v.string(), url: v.string() }),
      changes: v.object({ name: v.optional(v.string()) }),
      parent: v.object({}),
      // A board's key is the host's to give, so there is no id to check a grant on before it exists: `create` is refused.
      id: boardId,
      createdIn: { id: boardId, readId: () => Option.none(), write: (spec) => spec },
      listedIn: "everything",
      idAfterChanges: () => "unchanged",
      permissions: ["read", "write"],
      permissionCapabilities: {
        read: ["Read board details", "List boards"],
        write: ["Rename boards", "Delete boards"],
      },
      requires: { create: "write", get: "read", list: "read", update: "write", remove: "write" },
      operations: {},
    }),
    task: defineResourceType({
      module: "tasks",
      label: "Tasks",
      description: "Tasks on each board",
      spec: v.object({ board: v.string(), title: v.string(), description: v.optional(v.string()) }),
      resource: v.object({
        id: v.string(),
        /** The board's own name for the task, e.g. "ABC-12". */
        key: v.string(),
        board: v.string(),
        title: v.string(),
        description: v.union(v.string(), v.null()),
        /** What the board calls the task's status, e.g. "In Progress". */
        status: v.string(),
        assignee: v.union(v.string(), v.null()),
        url: v.string(),
        updatedAt: v.number(),
      }),
      changes: v.object({ title: v.optional(v.string()), description: v.optional(v.string()), status: v.optional(v.string()) }),
      parent: v.object({ board: v.string() }),
      id: taskId,
      createdIn: { id: boardId, readId: ({ board }) => boardId.parseId(board), write: (spec, { parts }) => ({ ...spec, board: parts.board }) },
      listedIn: { id: boardId, readId: ({ board }) => boardId.parseId(board), write: (parent, { parts }) => ({ ...parent, board: parts.board }) },
      idAfterChanges: () => "unchanged",
      permissions: ["read", "write"],
      permissionCapabilities: {
        read: ["Read task details, status, and assignee", "List tasks on a board"],
        write: ["Create tasks on a board", "Update task titles, descriptions, and statuses", "Delete tasks"],
      },
      requires: { create: "write", get: "read", list: "read", update: "write", remove: "write" },
      operations: {},
    }),
  },
});

/** The functions a task board connector exposes, as the build checks them. */
export type TaskBoardComponentApi<Name extends ComponentName = ComponentName> = ProviderComponentApi<typeof taskBoard, Name>;
