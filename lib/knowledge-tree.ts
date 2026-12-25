export interface KnowledgeNode {
  id: string;
  name: string;
  chapter: string;
}

export interface Chapter {
  id: string;
  name: string;
  nodes: KnowledgeNode[];
}

/** Knowledge tree derived from a real Linux OS final exam paper (six sections). */
const RAW: Array<{ id: string; name: string; nodes: Array<[string, string]> }> = [
  {
    id: "user",
    name: "Users and permissions",
    nodes: [
      ["user-useradd", "Creating users and home directories with useradd"],
      ["user-passwd", "Setting and changing passwords with passwd"],
      ["user-passwd-file", "Fields of /etc/passwd"],
      ["user-shell", "Login shell and changing it with chsh"],
      ["user-switch", "Difference between su and a fresh login"],
    ],
  },
  {
    id: "cron",
    name: "Task scheduling",
    nodes: [
      ["cron-fields", "Order and meaning of the five crontab time fields"],
      ["cron-step", "Recurring schedules with */n and value lists"],
      ["cron-redirect", "Redirecting command output to a file"],
      ["cron-manage", "Using crontab -l / -e / -r"],
    ],
  },
  {
    id: "file",
    name: "Files and directories",
    nodes: [
      ["file-find", "Finding files by name and type with find"],
      ["file-batch", "Batch copying with xargs and -exec"],
      ["file-tar", "tar archiving and gzip compression flags"],
      ["file-chmod", "chmod numeric and symbolic notation"],
      ["file-perm-read", "Reading permission bits from ls -l"],
    ],
  },
  {
    id: "process",
    name: "Processes and jobs",
    nodes: [
      ["proc-top", "Running and quitting top"],
      ["proc-suspend", "Suspending and resuming jobs (Ctrl+Z / bg / fg)"],
      ["proc-jobs", "Listing jobs of the current terminal"],
      ["proc-kill", "Killing a process by job number or PID"],
    ],
  },
  {
    id: "shell",
    name: "Shell scripting",
    nodes: [
      ["shell-args", "Positional parameters and argument count ($1 / $# / $0)"],
      ["shell-test", "Conditionals and numeric comparison operators"],
      ["shell-loop", "for and while loop structures"],
      ["shell-exit", "Error messages and exit status"],
      ["shell-quote", "Variable expansion and the effect of quoting"],
    ],
  },
  {
    id: "make",
    name: "Compiling and Makefiles",
    nodes: [
      ["make-compile", "Compiling to object files with gcc -c"],
      ["make-link", "Linking object files into an executable"],
      ["make-phony", "Phony targets and the clean rule"],
      ["make-rule", "Makefile rules, prerequisites and variables"],
    ],
  },
];

export const CHAPTERS: Chapter[] = RAW.map((c) => ({
  id: c.id,
  name: c.name,
  nodes: c.nodes.map(([id, name]) => ({ id, name, chapter: c.name })),
}));

export const ALL_NODES: KnowledgeNode[] = CHAPTERS.flatMap((c) => c.nodes);

export function findNode(id: string | null): KnowledgeNode | undefined {
  if (!id) return undefined;
  return ALL_NODES.find((n) => n.id === id);
}

export const PRESET_SUBJECT = "Linux system administration";

/** Marker the model returns when no preset node fits the question. */
export const NEW_NODE = "new";

export interface CarriedNode {
  id: string;
  name: string;
  chapter: string;
  subject: string;
}

/**
 * Compact listing injected into the prompt. Nodes generated during earlier
 * diagnoses are appended so the model reuses them instead of minting a
 * near-duplicate for the same subject.
 */
export function nodeListForPrompt(generated: CarriedNode[] = []): string {
  const preset = CHAPTERS.map(
    (c) => `${c.name}:\n` + c.nodes.map((n) => `  - ${n.id} | ${n.name}`).join("\n"),
  ).join("\n");

  if (generated.length === 0) return preset;

  const bySubject = new Map<string, CarriedNode[]>();
  for (const node of generated) {
    const list = bySubject.get(node.subject) ?? [];
    list.push(node);
    bySubject.set(node.subject, list);
  }

  const extra = Array.from(bySubject.entries())
    .map(
      ([subject, nodes]) =>
        `${subject} (added earlier):\n` +
        nodes.map((n) => `  - ${n.id} | ${n.chapter} > ${n.name}`).join("\n"),
    )
    .join("\n");

  return `${PRESET_SUBJECT}:\n${preset}\n\n${extra}`;
}
