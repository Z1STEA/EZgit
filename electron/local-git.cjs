/*
  EZGit local Git operations. main.cjs calls these from its IPC handlers.

  - This file has no Electron imports, so it can be tested with plain Node.
  - Every Git command is run with execFile/spawn and an argument list (never a
    shell), so folder names, file names and messages can never run as commands.
  - Nothing here deletes or overwrites the user's work without Git's own safety
    checks, and EZGit only reports success when Git reports success.

  EZGit words used in messages:
    Save Point = Commit, Experiment Version = Branch, Upload Changes = Push,
    Load Changes = Pull, Check for Updates = Fetch, Combine = Merge.
*/
const { execFile, spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const execFileAsync = promisify(execFile);

const GIT_OPTIONS = { windowsHide: true, maxBuffer: 10 * 1024 * 1024 };
const NETWORK_TIMEOUT_MS = 2 * 60 * 1000;

// Status codes Git uses for files with a conflict ("both changed").
const CONFLICT_CODES = ["DD", "AU", "UD", "UA", "DU", "AA", "UU"];


/* ---------- Small helpers ---------- */

function runGit(rootPath, args, extraOptions = {}) {
  return execFileAsync("git", ["-C", rootPath, ...args], { ...GIT_OPTIONS, ...extraOptions });
}

/* Runs Git and returns its output, or null if the command failed. */
async function tryGit(rootPath, args) {
  try {
    const result = await runGit(rootPath, args);
    return result.stdout.trim();
  } catch {
    return null;
  }
}

/* Runs Git and sends text to it (used for long lists of file names). */
function runGitWithInput(rootPath, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn("git", ["-C", rootPath, ...args], { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", code => {
      if (code === 0) return resolve({ stdout, stderr });
      const error = new Error(stderr.trim() || `Git stopped with code ${code}.`);
      error.stderr = stderr;
      error.stdout = stdout;
      reject(error);
    });
    child.stdin.end(input);
  });
}

function gitMissingError() {
  return new Error("Git could not be found. Check that Git for Windows is installed and available in PATH.");
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/* Returns the top folder of the Git project, or null if the folder is not a Git project. */
async function findRepoRoot(folderPath) {
  try {
    const result = await runGit(folderPath, ["rev-parse", "--show-toplevel"]);
    return path.normalize(result.stdout.trim());
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    return null;
  }
}

async function listRemotes(rootPath) {
  const output = await tryGit(rootPath, ["remote"]);
  return (output || "").split(/\r?\n/).filter(Boolean);
}

async function isMergeInProgress(rootPath) {
  return Boolean(await tryGit(rootPath, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]));
}

/* The remote this Experiment Version uploads to / loads from. */
async function chooseRemote(rootPath, branch, remotes) {
  const configured = branch ? await tryGit(rootPath, ["config", "--get", `branch.${branch}.remote`]) : null;
  if (configured && remotes.includes(configured)) return configured;
  return remotes.includes("origin") ? "origin" : remotes[0];
}


/* ---------- Status (Check project changes) ---------- */

/* Reads the first line of "git status --branch", for example:
   "## main...origin/main [ahead 1, behind 2]", "## No commits yet on main", "## HEAD (no branch)" */
function readBranchLine(branchLine) {
  const info = { branch: null, detached: false, noCommits: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0 };
  if (!branchLine.startsWith("## ")) return info;
  const header = branchLine.slice(3);

  const newProject = header.match(/^(?:No commits yet on|Initial commit on) (.+)$/);
  if (newProject) {
    info.branch = newProject[1];
    info.noCommits = true;
    return info;
  }
  if (header.startsWith("HEAD (no branch)")) {
    info.detached = true;
    return info;
  }

  const parts = header.match(/^(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/);
  if (!parts) return info;
  info.branch = parts[1];
  info.upstream = parts[2] || null;
  const flags = parts[3] || "";
  info.upstreamGone = /gone/.test(flags);
  info.ahead = Number((flags.match(/ahead (\d+)/) || [])[1] || 0);
  info.behind = Number((flags.match(/behind (\d+)/) || [])[1] || 0);
  return info;
}

function describeStatusCode(code) {
  if (CONFLICT_CODES.includes(code)) return "conflict";
  if (code === "??") return "untracked";
  if (code.includes("R")) return "renamed";
  if (code.includes("A")) return "added";
  if (code.includes("D")) return "deleted";
  return "modified";
}

/* Reads "git status --porcelain=v1 -z" output. "-z" keeps unusual file names
   (spaces, accents) exactly as they are. Renamed files have two names. */
function parseStatusOutput(output) {
  const parts = output.split("\0");
  let branchLine = "";
  const files = [];
  for (let index = 0; index < parts.length; index++) {
    const entry = parts[index];
    if (!entry) continue;
    if (entry.startsWith("## ")) {
      branchLine = entry;
      continue;
    }
    const code = entry.slice(0, 2);
    const filePath = entry.slice(3);
    let originalPath = null;
    if (code[0] === "R" || code[0] === "C") {
      index++;
      originalPath = parts[index] || null;
    }
    files.push({ code, state: describeStatusCode(code), path: filePath, originalPath });
  }
  return { branchLine, files };
}

async function readProjectStatus(rootPath) {
  const result = await runGit(rootPath, ["status", "--porcelain=v1", "-z", "--branch", "--untracked-files=all"]);
  const { branchLine, files } = parseStatusOutput(result.stdout);
  const sync = readBranchLine(branchLine);
  const remotes = await listRemotes(rootPath);
  const mergeInProgress = await isMergeInProgress(rootPath);

  return {
    isRepo: true,
    folderPath: rootPath,
    folderName: path.basename(rootPath),
    branch: sync.branch || "No Experiment Version",
    detached: sync.detached,
    noCommits: sync.noCommits,
    hasRemote: remotes.length > 0,
    upstream: sync.upstream,
    upstreamGone: sync.upstreamGone,
    ahead: sync.ahead,
    behind: sync.behind,
    mergeInProgress,
    conflictCount: files.filter(file => file.state === "conflict").length,
    files
  };
}


/* ---------- Create Save Point (Commit) ---------- */

function identityError() {
  return new Error(
    "Git needs your author details before it can create a Save Point. " +
    "Open PowerShell and run: git config --global user.name \"Your Name\" " +
    "and git config --global user.email \"you@example.com\". Then try again."
  );
}

/* Files that still contain conflict markers (<<<<<<< / >>>>>>>) are not ready to save. */
function findUnresolvedFiles(rootPath, conflictFiles) {
  return conflictFiles.filter(file => {
    try {
      const text = fs.readFileSync(path.join(rootPath, file.path), "utf8");
      return /^<{7}(?: |$)/m.test(text) && /^>{7}(?: |$)/m.test(text);
    } catch {
      return false; // The file was deleted, which is a valid way to resolve it.
    }
  });
}

/*
  selectedPaths: an array of file paths the user ticked, or null for "all files".
  Only paths that appear in the project's current status are accepted.
*/
async function createSavePoint(rootPath, commitMessage, selectedPaths) {
  if (typeof commitMessage !== "string" || !commitMessage.trim()) {
    throw new Error("Enter a short message before creating a Save Point.");
  }
  const message = commitMessage.trim();
  if (message.length > 200) {
    throw new Error("Keep the Save Point message under 200 characters.");
  }

  const status = await readProjectStatus(rootPath);
  if (!status.files.length) {
    throw new Error("There are no changes to save. Your project is already up to date.");
  }

  // Finishing a Combine (merge): every file is included, and conflicts must be fixed first.
  if (status.mergeInProgress) {
    const unresolved = findUnresolvedFiles(rootPath, status.files.filter(file => file.state === "conflict"));
    if (unresolved.length) {
      throw new Error(
        "These files still have both versions marked inside them: " +
        unresolved.map(file => file.path).join(", ") +
        ". Open each one, keep the parts you want, remove the <<<<<<< ======= >>>>>>> lines, save, then try again."
      );
    }
  }

  let pathsToSave = null; // null means "all files"
  let pathsToAdd = [];
  let savedCount = status.files.length;
  if (!status.mergeInProgress && Array.isArray(selectedPaths)) {
    const allowed = new Map();
    for (const file of status.files) allowed.set(file.path, file);

    const chosen = [...new Set(selectedPaths.filter(item => typeof item === "string"))];
    if (!chosen.length) {
      throw new Error("Tick at least one file to include in this Save Point.");
    }
    const unknown = chosen.filter(item => !allowed.has(item));
    if (unknown.length) {
      throw new Error("Some files have changed since the list was shown. Click Check project changes and try again.");
    }

    if (chosen.length < status.files.length) {
      savedCount = chosen.length;
      pathsToSave = [];
      pathsToAdd = [];
      for (const item of chosen) {
        const file = allowed.get(item);
        pathsToSave.push(item);
        if (file.originalPath) pathsToSave.push(file.originalPath); // a rename also removes the old name
        // Only files with changes Git has not recorded yet need "git add".
        // (Already-staged renames and deletions would make "git add" fail.)
        if (file.code === "??" || file.code[1] !== " ") pathsToAdd.push(item);
      }
    }
  }

  try {
    if (pathsToSave) {
      // File names are sent through stdin (separated by NUL characters) and read
      // literally, so they are never treated as options or patterns.
      if (pathsToAdd.length) {
        await runGitWithInput(rootPath, ["--literal-pathspecs", "add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], pathsToAdd.join("\0"));
      }
      await runGitWithInput(rootPath, ["--literal-pathspecs", "commit", "-m", message, "--pathspec-from-file=-", "--pathspec-file-nul"], pathsToSave.join("\0"));
    } else {
      await runGit(rootPath, ["add", "--all"]);
      await runGit(rootPath, ["commit", "-m", message]);
    }
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    const detail = String(error.stderr || error.message || "");
    if (/user\.name|user\.email|Author identity unknown/i.test(detail)) throw identityError();
    if (/nothing to commit|no changes added/i.test(detail)) throw new Error("There are no changes to save.");
    throw new Error(detail.trim() || "Git could not create this Save Point.");
  }

  return {
    success: true,
    finishedCombine: status.mergeInProgress,
    message: status.mergeInProgress
      ? "Save Point created. Combining is finished."
      : `Save Point created with ${plural(savedCount, "file")}.`
  };
}


/* ---------- Signing in to GitHub for Upload / Check / Load ---------- */

/*
  For GitHub HTTPS remotes, Git asks a small helper script ("askpass") for a
  username and password. The script prints two environment variables that EZGit
  sets for one git process only. So the token is never put in the remote URL,
  in command arguments, in Git's config, in logs, or sent to the renderer.
  "-c credential.helper=" turns off saved Windows Git credentials for that one
  command, so Git uses the account the user connected in EZGit.
*/
const ASKPASS_SCRIPT = [
  "#!/bin/sh",
  "# EZGit sign-in helper. Git runs this when GitHub asks for a username or password.",
  "case \"$1\" in",
  "  Username*) printf '%s\\n' \"$EZGIT_GIT_USERNAME\" ;;",
  "  *) printf '%s\\n' \"$EZGIT_GIT_PASSWORD\" ;;",
  "esac",
  ""
].join("\n");

/* Writes the helper script into EZGit's app data folder (once) and returns its path. */
function ensureAskpassScript(folder) {
  const scriptPath = path.join(folder, "ezgit-askpass.sh");
  let current = null;
  try { current = fs.readFileSync(scriptPath, "utf8"); } catch {}
  if (current !== ASKPASS_SCRIPT) {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(scriptPath, ASKPASS_SCRIPT, { mode: 0o700 });
  }
  return scriptPath;
}

function isGitHubHttpsUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.toLowerCase() === "github.com";
  } catch {
    return false;
  }
}

/* Removes any "user:password@" part from URLs before showing Git's output. */
function hideCredentials(text) {
  return String(text || "").replace(/(https?:\/\/)[^\/\s@]+@/gi, "$1");
}

/* Builds the extra Git options and environment needed to talk to the remote. */
async function prepareNetwork(rootPath, remoteName, token, askpassFolder) {
  const remoteUrl = await tryGit(rootPath, ["remote", "get-url", remoteName]);
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
  const configArgs = [];

  if (remoteUrl && isGitHubHttpsUrl(remoteUrl)) {
    if (!token) {
      throw new Error("Connect your GitHub account first (use the profile button at the top right), then try again.");
    }
    configArgs.push("-c", "credential.helper=");
    env.GIT_ASKPASS = ensureAskpassScript(askpassFolder);
    env.EZGIT_GIT_USERNAME = "x-access-token";
    env.EZGIT_GIT_PASSWORD = token;
  }
  // Other remotes (for example SSH) use the computer's own Git sign-in setup.
  return { configArgs, env };
}

/* Runs a Git command that talks to GitHub, with sign-in and a time limit. */
async function runNetworkGit(rootPath, network, args, actionText) {
  try {
    return await runGit(rootPath, [...network.configArgs, ...args], { env: network.env, timeout: NETWORK_TIMEOUT_MS });
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    if (error.killed) {
      throw new Error(`This took too long and was stopped while trying to ${actionText}. Check your internet connection and try again.`);
    }
    throw new Error(friendlyNetworkError(hideCredentials(error.stderr || error.message), actionText));
  }
}

/* Turns Git's technical error output into a beginner-friendly explanation. */
function friendlyNetworkError(detail, actionText = "upload your changes") {
  if (/non-fast-forward|fetch first|Updates were rejected/i.test(detail)) {
    return "GitHub has newer changes that are not on your computer yet. " +
      "Use Check for Updates and Load Changes first, then upload again. Nothing was uploaded.";
  }
  if (/OAuth App access restrictions|organization has enabled OAuth App/i.test(detail)) {
    return "This Project Box belongs to an organisation that has not approved EZGit yet. " +
      "An organisation owner needs to allow EZGit on GitHub first.";
  }
  if (/protected branch|GH006/i.test(detail)) {
    return "This Experiment Version is protected on GitHub, so changes cannot be uploaded to it directly. " +
      "Upload to a different Experiment Version and Ask if you can edit (GitHub term: Pull Request).";
  }
  if (/Invalid username or (password|token)|Authentication failed|could not read Username|could not read Password|terminal prompts disabled/i.test(detail)) {
    return "GitHub did not accept the sign-in. Try disconnecting and reconnecting your GitHub account, then try again.";
  }
  if (/Permission to .* denied|returned error: 403/i.test(detail)) {
    return "Your GitHub account does not have permission to do this for this Project Box. " +
      "You may need to Copy Project (GitHub term: Fork) or ask the owner for access.";
  }
  if (/Repository not found|does not appear to be a git repository|returned error: 404/i.test(detail)) {
    return "GitHub could not find this Project Box, or your account cannot access it. " +
      "Check that it still exists and that you are connected with the right GitHub account.";
  }
  if (/Could not resolve host|Failed to connect|Couldn't connect|Connection timed out|Connection reset|unable to access|Network is unreachable/i.test(detail)) {
    return "EZGit could not reach GitHub. Check your internet connection and try again.";
  }
  const lastLines = detail.trim().split(/\r?\n/).slice(-3).join(" ");
  return `Git could not ${actionText}. ` + (lastLines || "No details were given.");
}

/* Checks shared by Upload and Load: on a branch, has Save Points, no unfinished Combine. */
async function requireReadyBranch(rootPath) {
  const branch = await tryGit(rootPath, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (!branch) {
    throw new Error("You are not on an Experiment Version right now (Git calls this a \"detached HEAD\"). " +
      "Switch to an Experiment Version first.");
  }
  if (!(await tryGit(rootPath, ["rev-parse", "--verify", "--quiet", "HEAD"]))) {
    throw new Error("Create a Save Point first.");
  }
  if (await isMergeInProgress(rootPath)) {
    throw new Error("You are in the middle of combining changes. Finish it with a Save Point, or use Undo Load Changes, first.");
  }
  const remotes = await listRemotes(rootPath);
  if (!remotes.length) {
    throw new Error("This project is not linked to GitHub yet (it has no remote).");
  }
  return { branch, remotes };
}


/* ---------- Upload Changes (Push) ---------- */

async function uploadCurrentBranch({ rootPath, token, askpassFolder }) {
  const { branch, remotes } = await requireReadyBranch(rootPath);

  // Does this branch already have a matching branch on GitHub (an upstream)?
  const upstream = await tryGit(rootPath, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  const upstreamRemote = upstream ? await tryGit(rootPath, ["config", "--get", `branch.${branch}.remote`]) : null;
  const upstreamRef = upstream ? await tryGit(rootPath, ["config", "--get", `branch.${branch}.merge`]) : null;
  const hasUpstream = Boolean(upstream && upstreamRemote && upstreamRef && remotes.includes(upstreamRemote));
  const remoteName = await chooseRemote(rootPath, branch, remotes);

  if (hasUpstream) {
    const aheadText = await tryGit(rootPath, ["rev-list", "--count", "@{u}..HEAD"]);
    if (aheadText === "0") {
      return { uploaded: false, branch, message: "Everything is already uploaded. There are no new Save Points to send." };
    }
  }

  const network = await prepareNetwork(rootPath, remoteName, token, askpassFolder);
  // With an upstream, push exactly to it; otherwise create the branch on GitHub.
  const pushArgs = hasUpstream
    ? ["push", remoteName, `HEAD:${upstreamRef}`]
    : ["push", "--set-upstream", remoteName, branch];
  await runNetworkGit(rootPath, network, pushArgs, "upload your changes");

  return {
    uploaded: true,
    branch,
    createdOnGitHub: !hasUpstream,
    message: hasUpstream
      ? `Your Save Points on "${branch}" were uploaded to GitHub.`
      : `"${branch}" is now on GitHub, and your Save Points were uploaded.`
  };
}


/* ---------- Check for Updates (Fetch) ---------- */

/* Downloads information about new Save Points from GitHub. It never changes the user's files. */
async function checkForUpdates({ rootPath, token, askpassFolder }) {
  const remotes = await listRemotes(rootPath);
  if (!remotes.length) {
    throw new Error("This project is not linked to GitHub yet (it has no remote), so there is nothing to check.");
  }
  const branch = await tryGit(rootPath, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const remoteName = await chooseRemote(rootPath, branch, remotes);
  const network = await prepareNetwork(rootPath, remoteName, token, askpassFolder);
  await runNetworkGit(rootPath, network, ["fetch", remoteName], "check for updates");

  const status = await readProjectStatus(rootPath);
  let message;
  if (!status.upstream || status.upstreamGone) {
    message = "Checked GitHub. This Experiment Version is not on GitHub yet, so there is nothing to load.";
  } else if (status.behind > 0) {
    message = `GitHub has ${plural(status.behind, "new Save Point")}. Click Load Changes to bring ${status.behind === 1 ? "it" : "them"} to your computer.`;
  } else {
    message = "You are up to date. GitHub has nothing new for this Experiment Version.";
  }
  return { behind: status.behind, message };
}


/* ---------- Load Changes (Pull) ---------- */

/*
  Safe version of "git pull": fetch, then combine (merge) GitHub's Save Points.
  - Refuses if there are unsaved changes, so nothing on the computer is overwritten.
  - If the same lines changed on both sides, Git stops and marks the files.
    EZGit reports them so the user can review them, or undo.
*/
async function loadChanges({ rootPath, token, askpassFolder }) {
  const { branch, remotes } = await requireReadyBranch(rootPath);

  const before = await readProjectStatus(rootPath);
  if (before.files.length) {
    throw new Error(
      `You have ${plural(before.files.length, "changed file")} that ${before.files.length === 1 ? "is" : "are"} not in a Save Point yet. ` +
      "Create a Save Point first, so loading changes from GitHub cannot overwrite your work."
    );
  }
  if (!before.upstream || before.upstreamGone) {
    throw new Error("This Experiment Version is not on GitHub yet, so there is nothing to load. Use Upload Changes to add it.");
  }

  const remoteName = await chooseRemote(rootPath, branch, remotes);
  const network = await prepareNetwork(rootPath, remoteName, token, askpassFolder);
  await runNetworkGit(rootPath, network, ["fetch", remoteName], "load changes");

  const behind = Number(await tryGit(rootPath, ["rev-list", "--count", "HEAD..@{u}"]) || 0);
  if (behind === 0) {
    return { loaded: false, conflicts: [], message: "You are up to date. GitHub has nothing new to load." };
  }
  const ahead = Number(await tryGit(rootPath, ["rev-list", "--count", "@{u}..HEAD"]) || 0);

  try {
    await runGit(rootPath, ["merge", "--no-edit", "@{u}"]);
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    const conflictList = await tryGit(rootPath, ["diff", "--name-only", "--diff-filter=U"]);
    const conflicts = (conflictList || "").split(/\r?\n/).filter(Boolean);
    if (conflicts.length) {
      return {
        loaded: false,
        conflicts,
        message: "Some files have changes both on your computer and on GitHub. " +
          "EZGit needs you to review these changes before combining them."
      };
    }
    const detail = String(error.stderr || error.message || "");
    if (/user\.name|user\.email|Author identity unknown/i.test(detail)) throw identityError();
    throw new Error("Git could not combine the changes from GitHub. " + detail.trim().split(/\r?\n/).slice(-2).join(" "));
  }

  return {
    loaded: true,
    conflicts: [],
    message: ahead > 0
      ? `Loaded ${plural(behind, "Save Point")} from GitHub and combined ${behind === 1 ? "it" : "them"} with yours. Upload Changes to share the result.`
      : `Loaded ${plural(behind, "new Save Point")} from GitHub.`
  };
}

/* Undo an unfinished Combine: puts files back exactly as they were before Load Changes. */
async function undoLoadChanges(rootPath) {
  if (!(await isMergeInProgress(rootPath))) {
    throw new Error("There is nothing to undo. EZGit is not in the middle of combining changes.");
  }
  try {
    await runGit(rootPath, ["merge", "--abort"]);
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    throw new Error("Git could not undo this. " + String(error.stderr || error.message || "").trim());
  }
  return { message: "Load Changes was undone. Your files are back to how they were before." };
}


/* ---------- Experiment Versions (Branches) ---------- */

/* Lists Experiment Versions on this computer, plus ones that so far exist only on GitHub. */
async function listExperimentVersions(rootPath) {
  const fields = [
    "%(refname)", "%(upstream:short)", "%(upstream:track)",
    "%(committerdate:relative)", "%(contents:subject)", "%(HEAD)"
  ];
  const output = await runGit(rootPath, ["for-each-ref", `--format=${fields.join("%00")}`, "refs/heads", "refs/remotes"]);

  const local = [];
  const remote = [];
  for (const line of output.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const [ref, upstream, track, lastDate, lastMessage, head] = line.split("\0");
    if (ref.startsWith("refs/heads/")) {
      local.push({
        name: ref.slice("refs/heads/".length),
        upstream: upstream || null,
        upstreamGone: /gone/.test(track || ""),
        ahead: Number(((track || "").match(/ahead (\d+)/) || [])[1] || 0),
        behind: Number(((track || "").match(/behind (\d+)/) || [])[1] || 0),
        lastDate,
        lastMessage,
        isCurrent: (head || "").trim() === "*"
      });
    } else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD")) {
      const fullName = ref.slice("refs/remotes/".length);
      const slash = fullName.indexOf("/");
      if (slash < 1) continue;
      remote.push({ remote: fullName.slice(0, slash), name: fullName.slice(slash + 1), fullName, lastDate, lastMessage });
    }
  }

  const current = local.find(item => item.isCurrent)?.name
    || await tryGit(rootPath, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const onlyOnGitHub = remote.filter(item =>
    !local.some(branch => branch.name === item.name || branch.upstream === item.fullName));

  local.sort((a, b) => (b.isCurrent - a.isCurrent) || a.name.localeCompare(b.name));
  return { current: current || null, local, onlyOnGitHub };
}

/* Checks a new Experiment Version name with Git's own rules. */
async function checkNewVersionName(rootPath, rawName) {
  if (typeof rawName !== "string" || !rawName.trim()) {
    throw new Error("Type a name for the new Experiment Version, for example new-homepage.");
  }
  const name = rawName.trim();
  if (name.length > 100) throw new Error("Keep the name under 100 characters.");
  if (/\s/.test(name)) throw new Error("Names can't contain spaces. Use dashes instead, for example new-homepage.");
  if (name.startsWith("-") || name.includes("@{") || name === "HEAD") {
    throw new Error("That name can't be used. Use letters, numbers and dashes, for example new-homepage.");
  }
  if ((await tryGit(rootPath, ["check-ref-format", "--branch", name])) === null) {
    throw new Error("That name can't be used. Use letters, numbers, dashes or slashes, for example new-homepage.");
  }
  return name;
}

async function requireNoCombine(rootPath) {
  if (await isMergeInProgress(rootPath)) {
    throw new Error("You are in the middle of combining changes. Finish it with a Save Point, or use Undo Load Changes, first.");
  }
}

/* Create Experiment Version (git switch -c). Unsaved changes come along to the new version. */
async function createExperimentVersion(rootPath, rawName) {
  await requireNoCombine(rootPath);
  const name = await checkNewVersionName(rootPath, rawName);
  const versions = await listExperimentVersions(rootPath);
  if (versions.local.some(item => item.name === name)) {
    throw new Error(`An Experiment Version called "${name}" already exists. Pick another name, or switch to it.`);
  }
  try {
    await runGit(rootPath, ["switch", "-c", name]);
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    throw new Error("Git could not create this Experiment Version. " + String(error.stderr || error.message).trim());
  }
  return { message: `Created "${name}" and switched to it. New Save Points will go on this Experiment Version.` };
}

/* Change Experiment Version (git switch). Needs a clean project, so unsaved
   edits never end up on the wrong version. */
async function switchExperimentVersion(rootPath, name) {
  await requireNoCombine(rootPath);
  const versions = await listExperimentVersions(rootPath);
  const localVersion = versions.local.find(item => item.name === name);
  const githubVersion = versions.onlyOnGitHub.find(item => item.name === name);
  if (!localVersion && !githubVersion) {
    throw new Error("That Experiment Version was not found. Close this window and try again.");
  }
  if (versions.current === name) {
    return { message: `You are already on "${name}".` };
  }

  const status = await readProjectStatus(rootPath);
  if (status.files.length) {
    throw new Error(
      `You have ${plural(status.files.length, "changed file")} that ${status.files.length === 1 ? "is" : "are"} not in a Save Point yet. ` +
      "Create a Save Point first, so your work stays on the Experiment Version you made it on."
    );
  }

  try {
    if (localVersion) {
      await runGit(rootPath, ["switch", name]);
    } else {
      // Make a local copy that stays linked to the GitHub version.
      await runGit(rootPath, ["switch", "-c", name, "--track", githubVersion.fullName]);
    }
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    throw new Error("Git could not switch Experiment Version. " + String(error.stderr || error.message).trim().split(/\r?\n/).slice(-2).join(" "));
  }
  return {
    message: localVersion
      ? `Switched to "${name}". Your files now show this Experiment Version.`
      : `Got "${name}" from GitHub and switched to it.`
  };
}

/*
  Delete Experiment Version (git branch -D), on this computer only.
  If it has Save Points that are not in the current version, the first call
  returns needsConfirm so the user can be warned; it only deletes when confirmed.
*/
async function deleteExperimentVersion(rootPath, name, confirmed) {
  await requireNoCombine(rootPath);
  const versions = await listExperimentVersions(rootPath);
  const version = versions.local.find(item => item.name === name);
  if (!version) {
    throw new Error("That Experiment Version is not on your computer, so there is nothing to delete.");
  }
  if (version.isCurrent) {
    throw new Error("You can't delete the Experiment Version you are on. Switch to another one first.");
  }

  const uniqueCount = Number(await tryGit(rootPath, ["rev-list", "--count", `HEAD..refs/heads/${name}`]) || 0);
  if (uniqueCount > 0 && !confirmed) {
    const savedOnGitHub = version.upstream && !version.upstreamGone && version.ahead === 0;
    return {
      deleted: false,
      needsConfirm: true,
      uniqueCount,
      message:
        `"${name}" has ${plural(uniqueCount, "Save Point")} that ${uniqueCount === 1 ? "is" : "are"} not in "${versions.current}". ` +
        (savedOnGitHub
          ? "A copy is still on GitHub, so you could get it back from there."
          : "They are not on GitHub either, so deleting will lose them.")
    };
  }

  try {
    await runGit(rootPath, ["branch", "-D", name]);
  } catch (error) {
    if (error.code === "ENOENT") throw gitMissingError();
    throw new Error("Git could not delete this Experiment Version. " + String(error.stderr || error.message).trim());
  }
  return {
    deleted: true,
    message: `Deleted "${name}" from your computer.` + (version.upstream ? " The copy on GitHub was not deleted." : "")
  };
}


/* ---------- Project Map (all Experiment Versions drawn as a metro map) ---------- */

const PROJECT_MAP_LIMIT = 60;

/* Picks the name shown for a line on the map, e.g. "main". */
function pickLineName(refs) {
  if (!refs.length) return null;
  const preferred = refs.find(ref => ref.isCurrent)
    || refs.find(ref => ref.kind === "local" && /^(main|master)$/.test(ref.name))
    || refs.find(ref => ref.kind === "local")
    || refs[0];
  return preferred.name;
}

/*
  Reads the newest Save Points of every Experiment Version and places each one
  in a "lane" (a row of the metro map), newest first.
  Returns plain data only; the window draws it. Nothing in the project changes.
*/
async function readProjectMap(rootPath, limit = PROJECT_MAP_LIMIT) {
  const currentBranch = await tryGit(rootPath, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const headHash = await tryGit(rootPath, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  const empty = { commits: [], edges: [], lines: [], laneCount: 0, truncated: false, currentBranch, limit };
  if (!headHash) return empty;

  // 1. The newest Save Points across local and GitHub Experiment Versions.
  const log = await runGit(rootPath, [
    "log", "--branches", "--remotes", "HEAD", "--topo-order", `--max-count=${limit + 1}`,
    "--format=%H%x00%P%x00%an%x00%ar%x00%s"
  ]);
  const allCommits = log.stdout.split("\n").filter(Boolean).map(line => {
    const [hash, parents, author, date, message] = line.split("\0");
    return { hash, parents: parents ? parents.split(" ") : [], author, date, message };
  });
  const truncated = allCommits.length > limit;
  const commits = allCommits.slice(0, limit);

  // 2. Which Experiment Version names point at which Save Point.
  const refOutput = await runGit(rootPath, ["for-each-ref", "--format=%(objectname)%00%(refname)", "refs/heads", "refs/remotes"]);
  const refsByHash = new Map();
  for (const line of refOutput.stdout.split("\n").filter(Boolean)) {
    const [hash, ref] = line.split("\0");
    if (ref.endsWith("/HEAD")) continue;
    const isLocal = ref.startsWith("refs/heads/");
    const name = isLocal ? ref.slice("refs/heads/".length) : ref.slice("refs/remotes/".length);
    if (!refsByHash.has(hash)) refsByHash.set(hash, []);
    refsByHash.get(hash).push({ name, kind: isLocal ? "local" : "github", isCurrent: isLocal && name === currentBranch });
  }
  // A GitHub copy at the same Save Point as the local version is shown once, as "synced".
  for (const [hash, refs] of refsByHash) {
    const githubShortNames = new Set(refs
      .filter(ref => ref.kind === "github")
      .map(ref => ref.name.slice(ref.name.indexOf("/") + 1)));
    const localNames = new Set(refs.filter(ref => ref.kind === "local").map(ref => ref.name));
    const kept = refs.filter(ref =>
      ref.kind === "local" || !localNames.has(ref.name.slice(ref.name.indexOf("/") + 1)));
    for (const ref of kept) {
      if (ref.kind === "local") ref.synced = githubShortNames.has(ref.name);
    }
    refsByHash.set(hash, kept);
  }

  // 3. Save Points that exist only on GitHub (not in any version on this computer).
  const githubOnlyOutput = await tryGit(rootPath, ["rev-list", "--remotes", "--not", "--branches", "HEAD"]);
  const githubOnly = new Set((githubOnlyOutput || "").split(/\r?\n/).filter(Boolean));

  // 4. Lane layout. Walk from newest to oldest; each lane "expects" the next
  //    Save Point of its line. A new line gets a free lane, keeping room on its
  //    right for the name label.
  const lanes = [];   // { expects, line, freedRow }
  const lines = [];   // { name, colorIndex }
  let nextColor = 1;
  const newLine = name => {
    const isMain = name && /^(?:[^/]+\/)?(main|master)$/.test(name);
    lines.push({ name, colorIndex: isMain ? 0 : nextColor++ });
    return lines.length - 1;
  };
  const freeLane = (row, roomNeeded) => {
    const index = lanes.findIndex(lane => lane.expects === null && row - lane.freedRow >= roomNeeded);
    if (index !== -1) return index;
    lanes.push({ expects: null, line: null, freedRow: -Infinity });
    return lanes.length - 1;
  };

  const placed = new Map();
  const pendingEdges = [];
  commits.forEach((commit, row) => {
    const refs = refsByHash.get(commit.hash) || [];
    const waiting = lanes.map((lane, index) => lane.expects === commit.hash ? index : -1).filter(index => index !== -1);

    // When several lines meet at this Save Point, main (or the version you're on)
    // keeps going; the other lines curve into it here and their lanes become free.
    const lineOf = index => lines[lanes[index].line];
    let col = waiting.find(index => lineOf(index)?.colorIndex === 0);
    if (col === undefined) col = waiting.find(index => lineOf(index)?.name === currentBranch);
    if (col === undefined) col = waiting[0];
    for (const index of waiting) {
      if (index === col) continue;
      lanes[index].expects = null;
      lanes[index].freedRow = row;
    }
    if (col === undefined) {
      // The newest Save Point of a line: start it on a free lane, keeping room
      // on its right for the name label.
      col = freeLane(row, refs.length ? 4 : 1);
      lanes[col].line = newLine(pickLineName(refs));
    } else if (refs.length) {
      const name = pickLineName(refs);
      const named = refs.find(ref => ref.name === name);
      const laneLine = lines[lanes[col].line];
      if (laneLine.name === null) {
        // An unnamed line reaching a named Save Point takes that name.
        laneLine.name = name;
        if (/^(?:[^/]+\/)?(main|master)$/.test(name)) laneLine.colorIndex = 0;
      } else if (named.kind === "local" && laneLine.name !== name) {
        // Another version started from here (e.g. dark-mode from main):
        // from this Save Point back in time, the line belongs to this version.
        lanes[col].line = newLine(name);
      }
    }
    const line = lanes[col].line;

    placed.set(commit.hash, {
      hash: commit.hash,
      short: commit.hash.slice(0, 7),
      author: commit.author,
      date: commit.date,
      message: commit.message,
      row,
      col,
      line,
      refs,
      isHead: commit.hash === headHash,
      onlyOnGitHub: githubOnly.has(commit.hash),
      parentCount: commit.parents.length
    });

    // First parent continues this lane; extra parents (a combine) join from other lanes.
    commit.parents.forEach((parent, parentIndex) => {
      let lane = col;
      if (parentIndex === 0) {
        lanes[col].expects = parent;
      } else {
        lane = lanes.findIndex(item => item.expects === parent);
        if (lane === -1) {
          lane = freeLane(row, 1);
          lanes[lane].expects = parent;
          lanes[lane].line = newLine(null);
        }
      }
      pendingEdges.push({ child: commit.hash, parent, lane, line: lanes[lane].line, isCombine: parentIndex > 0 });
    });
    if (!commit.parents.length) {
      lanes[col].expects = null;
      lanes[col].freedRow = row;
    }
  });

  // 5. Connect each Save Point to the one before it. Older Save Points outside
  //    the map get a short line running off the left edge.
  const edges = pendingEdges.map(edge => {
    const from = placed.get(edge.child);
    const to = placed.get(edge.parent);
    return {
      from: { row: from.row, col: from.col },
      to: to ? { row: to.row, col: to.col } : { row: commits.length, col: edge.lane },
      lane: edge.lane,
      line: edge.line,
      isCombine: edge.isCombine,
      offMap: !to,
      onlyOnGitHub: from.onlyOnGitHub && (!to || to.onlyOnGitHub)
    };
  });

  return {
    commits: [...placed.values()],
    edges,
    lines,
    laneCount: lanes.length,
    truncated,
    currentBranch,
    limit
  };
}


module.exports = {
  readProjectMap,
  findRepoRoot,
  readProjectStatus,
  createSavePoint,
  uploadCurrentBranch,
  checkForUpdates,
  loadChanges,
  undoLoadChanges,
  listExperimentVersions,
  createExperimentVersion,
  switchExperimentVersion,
  deleteExperimentVersion,
  // Exported for testing:
  ensureAskpassScript,
  friendlyNetworkError,
  hideCredentials,
  parseStatusOutput,
  readBranchLine
};
