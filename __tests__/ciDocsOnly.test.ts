import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";

/**
 * Which pull requests may skip the type check and Jest (`scripts/ci-docs-only.sh`),
 * run against real merge commits, and that nothing but a pull request into dev
 * can reach that answer.
 */

const script = join(__dirname, "..", "scripts", "ci-docs-only.sh");
const workflow = readFileSync(join(__dirname, "..", ".github", "workflows", "android-release.yml"), "utf8");

let root: string;

function git(...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=ci", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function write(file: string, body: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

function commit(message: string) {
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", message);
}

/** Merges a branch holding `changes` into dev, the way GitHub builds a pull request. */
function mergePullRequest(...changes: (() => void)[]): string {
  git("checkout", "-q", "-b", "change");
  changes.forEach((change, index) => {
    change();
    commit(`change ${index}`);
  });
  const head = git("rev-parse", "HEAD");
  git("checkout", "-q", "dev");
  git("merge", "-q", "--no-ff", "-m", "merge", "change");
  return head;
}

function decide(headSha: string): { output: string; log: string } {
  const outputFile = join(root, ".git", "output");
  writeFileSync(outputFile, "");
  const log = execFileSync("bash", [script], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_OUTPUT: outputFile, PR_HEAD_SHA: headSha },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { output: readFileSync(outputFile, "utf8").trim(), log };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ci-docs-only-"));
  git("init", "-q", "-b", "dev");
  write("README.md", "readme\n");
  write("WHATS_NEW.md", "history\n");
  write("lib/a.ts", "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n");
  commit("base");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("a pull request that changes only guides", () => {
  it("is short, and the log says why", () => {
    const head = mergePullRequest(
      () => write("README.md", "new\n"),
      () => write("docs/deep/guide.md", "guide\n"),
    );
    const { output, log } = decide(head);
    expect(output).toBe("docs_only=true");
    expect(log).toContain("Type check and Jest skipped: all 2 changed files are guides");
  });
});

describe("everything runs", () => {
  it.each([
    ["a source file", "lib/a.ts"],
    ["the release history the app and tests read", "WHATS_NEW.md"],
    ["a pending release note", "whats-new/1-a.md"],
    ["a root guide nobody has listed", "NEW.md"],
    ["a guide outside docs", "modules/x/README.md"],
    ["a picture in docs", "docs/shot.png"],
  ])("for %s", (_, file) => {
    const head = mergePullRequest(() => write("README.md", "new\n"), () => write(file, "changed\n"));
    const { output, log } = decide(head);
    expect(output).toBe("docs_only=false");
    expect(log).toContain(`${file} is not a guide`);
  });

  it("when only the last commit of the pull request is a guide", () => {
    const head = mergePullRequest(() => write("lib/a.ts", "changed\n"), () => write("README.md", "new\n"));
    expect(decide(head).output).toBe("docs_only=false");
  });

  it("when a source file is moved into docs", () => {
    const head = mergePullRequest(() => {
      mkdirSync(join(root, "docs"));
      git("mv", "lib/a.ts", "docs/a.md");
    });
    expect(decide(head).output).toBe("docs_only=false");
  });

  it("when the pull request changes no file", () => {
    expect(decide(mergePullRequest(() => undefined)).output).toBe("docs_only=false");
  });

  it("when HEAD is not the pull request's merge commit", () => {
    const head = mergePullRequest(() => write("README.md", "new\n"));
    expect(decide("0".repeat(40)).output).toBe("docs_only=false");
    git("checkout", "-q", "change");
    expect(decide(head).output).toBe("docs_only=false");
  });

  it("when the base commit is missing", () => {
    const head = mergePullRequest(() => write("README.md", "new\n"));
    const base = git("rev-parse", "HEAD^1");
    rmSync(join(root, ".git", "objects", base.slice(0, 2), base.slice(2)));
    expect(decide(head).output).toBe("docs_only=false");
  });
});

describe("the workflow", () => {
  it("asks only on a pull request into dev, and a failed answer checks everything", () => {
    const step = workflow.split(/^ {6}- /m).find((block) => block.includes("run: bash scripts/ci-docs-only.sh"));
    expect(step).toContain("if: github.event_name == 'pull_request' && github.base_ref == 'dev'");
    expect(step).toContain("continue-on-error: true");
  });

  it("leaves out the type check and Jest, and nothing else", () => {
    const skippable = workflow.split(/^ {6}- /m).filter((block) => /^\s+if:.*docs_only/m.test(block));
    expect(skippable.map((block) => block.split("\n")[0])).toEqual(["name: Typecheck", "name: Unit tests"]);
    for (const block of skippable) expect(block).toContain("if: steps.scope.outputs.docs_only != 'true'");
  });
});
