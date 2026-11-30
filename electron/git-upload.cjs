/*
  EZGit "Upload Changes" (GitHub term: Push).

  This file has no Electron imports, so it can be tested with plain Node.
  main.cjs calls uploadCurrentBranch() from its "git:push" IPC handler.

  How sign-in works for GitHub HTTPS remotes:
  - Git asks a small helper script ("askpass") for a username and password.
  - The helper script prints values from two environment variables that EZGit
    sets for this single git process only.
  - So the token is never put in the remote URL, in command arguments, in Git's
    config, in logs, or sent back to the renderer.
  - "-c credential.helper=" turns off saved Windows Git credentials for this one
    push, so Git uses the account the user connected in EZGit.
*/
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const execFileAsync = promisify(execFile);

const GIT_OPTIONS = { windowsHide: true, maxBuffer: 5 * 1024 * 1024 };
const UPLOAD_TIMEOUT_MS = 2 * 60 * 1000;

// The helper script contains no secrets; it only reads environment variables.
const ASKPASS_SCRIPT = [
  "#!/bin/sh",
  "# EZGit sign-in helper. Git runs this when GitHub asks for a username or password.",
  "case \"$1\" in",
  "  Username*) printf '%s\\n' \"$EZGIT_GIT_USERNAME\" ;;",
  "  *) printf '%s\\n' \"$EZGIT_GIT_PASSWORD\" ;;",
  "esac",
  ""
].join("\n");

function runGit(rootPath, args, extraOptions = {}) {
  return execFileAsync("git", ["-C", rootPath, ...args], { ...GIT_OPTIONS, ...extraOptions });
}

async function tryGit(rootPath, args) {
  try {
    const result = await runGit(rootPath, args);
    return result.stdout.trim();
  } catch {
    return null;
  }
}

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

/* Turns Git's technical error output into a beginner-friendly explanation. */
function friendlyUploadError(detail) {
  if (/non-fast-forward|fetch first|Updates were rejected/i.test(detail)) {
    return "GitHub has newer changes that are not on your computer yet. " +
      "Load Changes first (GitHub term: Pull), then upload again. Nothing was uploaded.";
  }
  if (/OAuth App access restrictions|organization has enabled OAuth App/i.test(detail)) {
    return "This Project Box belongs to an organisation that has not approved EZGit yet. " +
      "An organisation owner needs to allow EZGit on GitHub before you can upload.";
  }
  if (/protected branch|GH006/i.test(detail)) {
    return "This Experiment Version is protected on GitHub, so changes cannot be uploaded to it directly. " +
      "Upload to a different Experiment Version and Ask if you can edit (GitHub term: Pull Request).";
  }
  if (/Invalid username or (password|token)|Authentication failed|could not read Username|could not read Password|terminal prompts disabled/i.test(detail)) {
    return "GitHub did not accept the sign-in. Try disconnecting and reconnecting your GitHub account, then upload again.";
  }
  if (/Permission to .* denied|returned error: 403/i.test(detail)) {
    return "Your GitHub account does not have permission to upload to this Project Box. " +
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
  return "Git could not upload your changes. " + (lastLines || "No details were given.");
}

/*
  Uploads the current Experiment Version (branch) to GitHub.
  options.rootPath      – the repository's top folder
  options.token         – the connected GitHub token (or null)
  options.askpassFolder – a private folder for the helper script
  Returns a plain result object; never includes the token.
*/
async function uploadCurrentBranch({ rootPath, token, askpassFolder }) {
  // 1. Which Experiment Version (branch) are we on?
  const branch = await tryGit(rootPath, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (!branch) {
    throw new Error("You are not on an Experiment Version right now (Git calls this a \"detached HEAD\"). " +
      "Switch to an Experiment Version before uploading.");
  }

  // 2. Is there at least one Save Point to upload?
  const hasCommits = await tryGit(rootPath, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  if (!hasCommits) {
    throw new Error("Create a Save Point first. There is nothing to upload yet.");
  }

  // 3. Is the project linked to GitHub (does it have a remote)?
  const remoteList = await tryGit(rootPath, ["remote"]);
  const remotes = (remoteList || "").split(/\r?\n/).filter(Boolean);
  if (!remotes.length) {
    throw new Error("This project is not linked to GitHub yet (it has no remote), so there is nowhere to upload to.");
  }

  // 4. Does this branch already have a matching branch on GitHub (an upstream)?
  const upstream = await tryGit(rootPath, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  const upstreamRemote = upstream ? await tryGit(rootPath, ["config", "--get", `branch.${branch}.remote`]) : null;
  const upstreamRef = upstream ? await tryGit(rootPath, ["config", "--get", `branch.${branch}.merge`]) : null;
  const hasUpstream = Boolean(upstream && upstreamRemote && upstreamRef && remotes.includes(upstreamRemote));

  const remoteName = hasUpstream
    ? upstreamRemote
    : (remotes.includes("origin") ? "origin" : remotes[0]);

  if (hasUpstream) {
    const aheadText = await tryGit(rootPath, ["rev-list", "--count", "@{u}..HEAD"]);
    if (aheadText === "0") {
      return { uploaded: false, branch, remoteName, message: "Everything is already uploaded. There are no new Save Points to send." };
    }
  }

  // 5. Prepare sign-in for GitHub HTTPS remotes.
  const remoteUrl = await tryGit(rootPath, ["remote", "get-url", remoteName]);
  const environment = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
  const configArgs = [];

  if (remoteUrl && isGitHubHttpsUrl(remoteUrl)) {
    if (!token) {
      throw new Error("Connect your GitHub account first (use the profile button at the top right), then upload again.");
    }
    configArgs.push("-c", "credential.helper=");
    environment.GIT_ASKPASS = ensureAskpassScript(askpassFolder);
    environment.EZGIT_GIT_USERNAME = "x-access-token";
    environment.EZGIT_GIT_PASSWORD = token;
  }
  // Other remotes (for example SSH) use the computer's own Git sign-in setup.

  // 6. Push. With an upstream, push exactly to it; otherwise create it on GitHub.
  const pushArgs = hasUpstream
    ? ["push", remoteName, `HEAD:${upstreamRef}`]
    : ["push", "--set-upstream", remoteName, branch];

  try {
    await runGit(rootPath, [...configArgs, ...pushArgs], { env: environment, timeout: UPLOAD_TIMEOUT_MS });
  } catch (error) {
    if (error.killed) {
      throw new Error("Uploading took too long and was stopped. Check your internet connection and try again.");
    }
    if (error.code === "ENOENT") {
      throw new Error("Git could not be found. Check that Git for Windows is installed and available in PATH.");
    }
    throw new Error(friendlyUploadError(hideCredentials(error.stderr || error.message)));
  }

  return {
    uploaded: true,
    branch,
    remoteName,
    createdOnGitHub: !hasUpstream,
    message: hasUpstream
      ? `Your Save Points on "${branch}" were uploaded to GitHub.`
      : `"${branch}" is now on GitHub, and your Save Points were uploaded.`
  };
}

module.exports = { uploadCurrentBranch, ensureAskpassScript, friendlyUploadError, hideCredentials, isGitHubHttpsUrl };
