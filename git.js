// EZGit local project support: open a folder, view changes, create Save Points,
// and Upload / Check for Updates / Load Changes with GitHub.
// All Git work happens in Electron's main process (see electron/local-git.cjs).
const localGitButton = document.querySelector('#openLocalProject');
const localGitSummary = document.querySelector('#localGitSummary');
const localGitFiles = document.querySelector('#localGitFiles');
const localGitCommit = document.querySelector('#localGitCommit');
const localGitCommitMessage = document.querySelector('#localGitCommitMessage');
const createLocalGitCommit = document.querySelector('#createLocalGitCommit');
const localGitCommitNote = document.querySelector('#localGitCommitNote');
const toggleAllLocalGit = document.querySelector('#toggleAllLocalGit');
const localGitActions = document.querySelector('#localGitActions');
const localGitSyncInfo = document.querySelector('#localGitSyncInfo');
const refreshLocalGit = document.querySelector('#refreshLocalGit');
const fetchLocalGit = document.querySelector('#fetchLocalGit');
const pullLocalGit = document.querySelector('#pullLocalGit');
const pushLocalGit = document.querySelector('#pushLocalGit');
const abortMergeLocalGit = document.querySelector('#abortMergeLocalGit');

// The most recent project status, used when creating a Save Point.
let lastLocalGitStatus = null;

// Beginner-friendly names for each kind of file change.
const localGitStateLabels = {
  modified: 'Changed',
  added: 'New file',
  deleted: 'Removed',
  untracked: 'Not tracked yet',
  renamed: 'Renamed',
  conflict: 'Needs review'
};

function escapeLocalGit(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function refreshLocalGitIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function localGitMessage(message) {
  localGitSummary.innerHTML = `<div class="local-git-empty">${message}</div>`;
  localGitFiles.innerHTML = '';
  localGitCommit.hidden = true;
  lastLocalGitStatus = null;
  showSyncState(null);
  showExampleProjectMap();
}


/* ---------- Sync line and buttons (Upload / Check / Load / Undo) ---------- */

/* Shows how this project compares with GitHub and which buttons make sense.
   Pass null to hide everything (for example when no Git project is open). */
function showSyncState(result) {
  pushLocalGit.hidden = true;
  fetchLocalGit.hidden = true;
  pullLocalGit.hidden = true;
  abortMergeLocalGit.hidden = true;
  localGitSyncInfo.textContent = '';
  localGitSyncInfo.classList.remove('warning');
  if (!result || !result.isRepo) return;

  // In the middle of combining (merging) changes from GitHub.
  if (result.mergeInProgress) {
    localGitSyncInfo.classList.add('warning');
    localGitSyncInfo.textContent = result.conflictCount > 0
      ? 'Some files have changes both on your computer and on GitHub. Open the files marked "Needs review" in VS Code, ' +
        'keep the parts you want, remove the <<<<<<< ======= >>>>>>> lines and save. Then create a Save Point to finish combining.'
      : 'All files are reviewed. Create a Save Point below to finish combining.';
    abortMergeLocalGit.hidden = false;
    return;
  }

  if (result.noCommits) {
    localGitSyncInfo.textContent = 'Create your first Save Point. After that you can upload it to GitHub.';
    return;
  }
  if (result.detached) {
    localGitSyncInfo.textContent = 'You are not on an Experiment Version right now, so uploading and loading are turned off.';
    return;
  }
  if (!result.hasRemote) {
    localGitSyncInfo.textContent = 'This project is not linked to GitHub yet, so there is nowhere to upload to.';
    return;
  }

  fetchLocalGit.hidden = false;
  const notes = [];
  if (!result.upstream || result.upstreamGone) {
    notes.push('This Experiment Version is not on GitHub yet. Upload Changes will add it.');
    pushLocalGit.hidden = false;
  } else {
    if (result.ahead > 0) {
      notes.push(`${plural(result.ahead, 'Save Point')} waiting to upload.`);
      pushLocalGit.hidden = false;
    }
    if (result.behind > 0) {
      notes.push(`GitHub has ${plural(result.behind, 'newer Save Point')} to load.`);
      pullLocalGit.hidden = false;
    }
    if (!result.ahead && !result.behind) {
      notes.push('Everything is uploaded. Use Check for Updates to see if GitHub has anything new.');
    }
  }
  localGitSyncInfo.textContent = notes.join(' ');
}


/* ---------- Changed files and Save Point area ---------- */

function renderLocalGitFiles(result) {
  const merging = result.mergeInProgress;
  localGitFiles.innerHTML = result.files.map(file => {
    const name = file.originalPath
      ? `${escapeLocalGit(file.originalPath)} → ${escapeLocalGit(file.path)}`
      : escapeLocalGit(file.path);
    return `
      <label class="local-git-file">
        <input type="checkbox" class="local-git-file-check" data-path="${escapeLocalGit(file.path)}" checked ${merging ? 'disabled' : ''}
          aria-label="Include ${escapeLocalGit(file.path)} in the Save Point">
        <span class="local-git-file-name">${name}</span>
        <span class="local-git-file-state ${escapeLocalGit(file.state)}">${escapeLocalGit(localGitStateLabels[file.state] || file.state)}</span>
      </label>`;
  }).join('');
  updateCommitNote();
}

function tickedLocalGitPaths() {
  return [...localGitFiles.querySelectorAll('.local-git-file-check:checked')].map(box => box.dataset.path);
}

/* Explains which files the next Save Point will include. */
function updateCommitNote() {
  const status = lastLocalGitStatus;
  if (!status) return;
  if (status.mergeInProgress) {
    localGitCommitNote.textContent = 'This Save Point finishes combining, so it includes every file.';
    toggleAllLocalGit.hidden = true;
    return;
  }
  const ticked = tickedLocalGitPaths().length;
  const total = status.files.length;
  localGitCommitNote.textContent = ticked === total
    ? `EZGit will include all ${plural(total, 'file')} in this Save Point. It stays on your computer until you upload it.`
    : `EZGit will include ${ticked} of ${plural(total, 'file')} in this Save Point. The others stay as unsaved changes.`;
  toggleAllLocalGit.hidden = total < 2;
  toggleAllLocalGit.textContent = ticked === total ? 'Untick all' : 'Tick all';
}

async function refreshLocalGitStatus() {
  if (!window.ezgit?.localGitStatus) {
    localGitMessage('Local Git is available in the EZGit desktop app.');
    return;
  }

  try {
    const result = await window.ezgit.localGitStatus();
    // A folder has been chosen, so the "Check project changes" button can be shown.
    localGitActions.hidden = false;

    if (!result.isRepo) {
      lastLocalGitStatus = null;
      localGitSummary.innerHTML = `
        <div class="local-git-details">
          <strong>${escapeLocalGit(result.folderName)}</strong>
          <code>${escapeLocalGit(result.folderPath)}</code>
        </div>`;
      localGitFiles.innerHTML = `
        <div class="local-git-empty-state">
          This folder is not a Git project yet, so EZGit can't track its changes.
          Try choosing the main folder of your project, the one that contains the hidden .git folder.
        </div>`;
      localGitCommit.hidden = true;
      showSyncState(null);
      showExampleProjectMap();
      return;
    }

    lastLocalGitStatus = result;
    showSyncState(result);

    localGitSummary.innerHTML = `
      <div class="local-git-details">
        <strong>${escapeLocalGit(result.folderName)}</strong>
        <span class="local-git-branch" title="GitHub term: Branch"><i data-lucide="git-branch"></i>Current Experiment Version: ${escapeLocalGit(result.branch)}</span>
        <button class="local-git-link local-git-branch-change" type="button" data-open-branches>Change or create</button>
        <code>${escapeLocalGit(result.folderPath)}</code>
      </div>`;

    if (!result.files.length) {
      localGitFiles.innerHTML = '<div class="local-git-empty-state">Your project is clean. There are no changes waiting to be saved.</div>';
      localGitCommit.hidden = true;
    } else {
      renderLocalGitFiles(result);
      localGitCommit.hidden = false;
    }

    refreshLocalGitIcons();
    refreshProjectMap();
  } catch (error) {
    localGitMessage(escapeLocalGit(error.message || 'Could not read this Git project.'));
  }
}


/* ---------- Buttons ---------- */

localGitButton?.addEventListener('click', async () => {
  if (!window.ezgit?.chooseLocalFolder) {
    localGitMessage('Opening folders is available in the EZGit desktop app, not the web version.');
    return;
  }

  localGitButton.disabled = true;
  localGitButton.textContent = 'Choose a folder…';

  try {
    const result = await window.ezgit.chooseLocalFolder();
    if (!result.canceled) {
      localGitCommitMessage.value = '';
      localGitMessage('Checking this project…');
      await refreshLocalGitStatus();
    }
  } catch (error) {
    localGitMessage(escapeLocalGit(error.message || 'Could not open that folder.'));
  } finally {
    localGitButton.disabled = false;
    localGitButton.innerHTML = '<i data-lucide="folder-open"></i> Open project folder';
    refreshLocalGitIcons();
  }
});

/* Runs one GitHub action (Upload / Check / Load / Undo) with a busy state.
   Shows Git's real result: EZGit never pretends something worked. */
async function runLocalGitAction(button, busyText, action) {
  const actionButtons = [refreshLocalGit, fetchLocalGit, pullLocalGit, pushLocalGit, abortMergeLocalGit, createLocalGitCommit];
  const originalHtml = button.innerHTML;
  actionButtons.forEach(item => { item.disabled = true; });
  button.innerHTML = `<i data-lucide="loader-circle"></i> ${busyText}`;
  refreshLocalGitIcons();

  try {
    const result = await action();
    if (result?.message) showToast(result.message);
  } catch (error) {
    showToast(error.message || 'Something went wrong.');
  } finally {
    actionButtons.forEach(item => { item.disabled = false; });
    button.innerHTML = originalHtml;
    await refreshLocalGitStatus();
  }
}

// Re-read the project's changes (for example after editing files in VS Code).
refreshLocalGit?.addEventListener('click', () => {
  refreshLocalGitStatus();
});

// Check for Updates (GitHub term: Fetch). Never changes the user's files.
fetchLocalGit?.addEventListener('click', () => {
  if (!window.ezgit?.localGitFetch) return showToast('Checking for updates is available in the EZGit desktop app.');
  runLocalGitAction(fetchLocalGit, 'Checking…', () => window.ezgit.localGitFetch());
});

// Load Changes (GitHub term: Pull).
pullLocalGit?.addEventListener('click', () => {
  if (!window.ezgit?.localGitPull) return showToast('Loading changes is available in the EZGit desktop app.');
  runLocalGitAction(pullLocalGit, 'Loading…', () => window.ezgit.localGitPull());
});

// Upload Changes (GitHub term: Push).
pushLocalGit?.addEventListener('click', () => {
  if (!window.ezgit?.localGitPush) return showToast('Uploading is available in the EZGit desktop app.');
  runLocalGitAction(pushLocalGit, 'Uploading…', () => window.ezgit.localGitPush());
});

// Undo Load Changes (GitHub term: Abort merge). Asks first, because review work is lost.
abortMergeLocalGit?.addEventListener('click', () => {
  if (!window.ezgit?.localGitAbortMerge) return;
  const sure = window.confirm(
    'Undo Load Changes?\n\nYour files will go back to exactly how they were before you clicked Load Changes. ' +
    'Any fixes you made to files marked "Needs review" will be lost.'
  );
  if (!sure) return;
  runLocalGitAction(abortMergeLocalGit, 'Undoing…', () => window.ezgit.localGitAbortMerge());
});

// Ticking or unticking a file updates the note under the Save Point box.
localGitFiles?.addEventListener('change', event => {
  if (event.target.classList.contains('local-git-file-check')) updateCommitNote();
});

toggleAllLocalGit?.addEventListener('click', () => {
  const boxes = [...localGitFiles.querySelectorAll('.local-git-file-check')];
  const tickAll = boxes.some(box => !box.checked);
  boxes.forEach(box => { box.checked = tickAll; });
  updateCommitNote();
});

createLocalGitCommit?.addEventListener('click', async () => {
  if (!window.ezgit?.localGitCommit) {
    localGitMessage('Creating Save Points is available in the EZGit desktop app.');
    return;
  }

  const message = localGitCommitMessage.value.trim();
  if (!message) {
    localGitCommitMessage.focus();
    showToast('Enter a message for this Save Point first.');
    return;
  }

  // While finishing a Combine every file is included, so no list is sent.
  const merging = Boolean(lastLocalGitStatus?.mergeInProgress);
  const selectedPaths = merging ? null : tickedLocalGitPaths();
  if (!merging && !selectedPaths.length) {
    showToast('Tick at least one file to include in this Save Point.');
    return;
  }

  createLocalGitCommit.disabled = true;
  createLocalGitCommit.innerHTML = '<i data-lucide="loader-circle"></i> Saving…';
  refreshLocalGitIcons();

  try {
    const result = await window.ezgit.localGitCommit(message, selectedPaths);
    localGitCommitMessage.value = '';
    showToast(result.message || 'Save Point created successfully!');
    await refreshLocalGitStatus();
  } catch (error) {
    showToast(error.message || 'Could not create this Save Point.');
  } finally {
    createLocalGitCommit.disabled = false;
    createLocalGitCommit.innerHTML = '<i data-lucide="git-commit-horizontal"></i> Create Save Point';
    refreshLocalGitIcons();
  }
});

localGitCommitMessage?.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    createLocalGitCommit?.click();
  }
});


/* ---------- Experiment Versions window (GitHub term: Branches) ---------- */

const branchModal = document.querySelector('#branchModal');
const branchModalContent = document.querySelector('#branchModalContent');
const newBranchName = document.querySelector('#newBranchName');
const createBranchButton = document.querySelector('#createBranchButton');

/* Opens the window. Also used by the "New experiment" button on the Versions page. */
function openExperimentVersions() {
  if (!window.ezgit?.localGitBranches) {
    showToast('Experiment Versions on your computer are available in the EZGit desktop app.');
    return;
  }
  if (!lastLocalGitStatus) {
    showToast('Open a local project folder on the Projects page first.');
    return;
  }
  newBranchName.value = '';
  branchModal.classList.add('open');
  loadExperimentVersions();
}

function closeExperimentVersions() {
  branchModal.classList.remove('open');
}

function describeVersionSync(version) {
  if (!version.upstream || version.upstreamGone) return 'Only on your computer';
  const parts = ['On GitHub'];
  if (version.ahead) parts.push(`${plural(version.ahead, 'Save Point')} to upload`);
  if (version.behind) parts.push(`${plural(version.behind, 'Save Point')} to load`);
  return parts.join(' · ');
}

function lastSavePointText(version) {
  return version.lastMessage
    ? `Last Save Point: "${escapeLocalGit(version.lastMessage)}" · ${escapeLocalGit(version.lastDate)}`
    : 'No Save Points yet';
}

async function loadExperimentVersions() {
  branchModalContent.textContent = 'Loading…';
  try {
    const versions = await window.ezgit.localGitBranches();

    const localRows = versions.local.map(version => `
      <div class="repo-data-row branch-row">
        <div class="repo-data-icon"><i data-lucide="git-branch"></i></div>
        <div class="branch-row-text">
          <b>${escapeLocalGit(version.name)}${version.isCurrent ? '<span class="branch-current-tag">You are here</span>' : ''}</b>
          <small>${describeVersionSync(version)}</small>
          <small>${lastSavePointText(version)}</small>
        </div>
        ${version.isCurrent ? '' : `
        <div class="branch-row-actions">
          <button class="local-git-refresh" type="button" data-switch-branch="${escapeLocalGit(version.name)}">Switch</button>
          <button class="local-git-refresh" type="button" data-delete-branch="${escapeLocalGit(version.name)}">Delete</button>
        </div>`}
      </div>`).join('');

    const githubRows = versions.onlyOnGitHub.map(version => `
      <div class="repo-data-row branch-row">
        <div class="repo-data-icon"><i data-lucide="cloud"></i></div>
        <div class="branch-row-text">
          <b>${escapeLocalGit(version.name)}</b>
          <small>Only on GitHub · ${lastSavePointText(version)}</small>
        </div>
        <div class="branch-row-actions">
          <button class="local-git-refresh" type="button" data-switch-branch="${escapeLocalGit(version.name)}">Get and switch</button>
        </div>
      </div>`).join('');

    branchModalContent.innerHTML = `
      <h3 class="branch-section-title">On your computer</h3>
      ${localRows || '<p class="local-git-empty-state">No Experiment Versions yet. Create your first Save Point to start one.</p>'}
      ${githubRows ? `<h3 class="branch-section-title">Only on GitHub</h3>${githubRows}` : ''}
      <p class="local-git-empty-state">Tip: use Check for Updates first to see the newest Experiment Versions on GitHub.</p>`;
    refreshLocalGitIcons();
  } catch (error) {
    branchModalContent.textContent = error.message || 'Could not read the Experiment Versions.';
  }
}

/* Runs a branch action, shows Git's real result, then refreshes the window and the panel. */
async function runBranchAction(button, busyText, action) {
  const originalHtml = button.innerHTML;
  branchModal.querySelectorAll('button').forEach(item => { item.disabled = true; });
  button.textContent = busyText;
  try {
    const result = await action();
    if (result?.message) showToast(result.message);
    return result;
  } catch (error) {
    showToast(error.message || 'Something went wrong.');
    return null;
  } finally {
    branchModal.querySelectorAll('button').forEach(item => { item.disabled = false; });
    button.innerHTML = originalHtml;
    await loadExperimentVersions();
    await refreshLocalGitStatus();
  }
}

createBranchButton?.addEventListener('click', async () => {
  const name = newBranchName.value.trim();
  if (!name) {
    newBranchName.focus();
    showToast('Type a name for the new Experiment Version, for example new-homepage.');
    return;
  }
  const result = await runBranchAction(createBranchButton, 'Creating…', () => window.ezgit.localGitCreateBranch(name));
  if (result) newBranchName.value = '';
});

newBranchName?.addEventListener('keydown', event => {
  if (event.key === 'Enter') createBranchButton?.click();
});

branchModalContent?.addEventListener('click', async event => {
  const switchButton = event.target.closest('[data-switch-branch]');
  if (switchButton) {
    await runBranchAction(switchButton, 'Switching…', () => window.ezgit.localGitSwitchBranch(switchButton.dataset.switchBranch));
    return;
  }

  const deleteButton = event.target.closest('[data-delete-branch]');
  if (deleteButton) {
    const name = deleteButton.dataset.deleteBranch;
    if (!window.confirm(`Delete the Experiment Version "${name}" from your computer?`)) return;

    // The first request only deletes if nothing would be lost; otherwise it explains and asks again.
    const result = await runBranchAction(deleteButton, 'Deleting…', () => window.ezgit.localGitDeleteBranch(name, false));
    if (result?.needsConfirm) {
      const sure = window.confirm(`${result.message}\n\nDelete "${name}" anyway?`);
      if (sure) {
        await runBranchAction(deleteButton, 'Deleting…', () => window.ezgit.localGitDeleteBranch(name, true));
      }
    }
  }
});

// The "Change or create" link next to the current Experiment Version.
localGitSummary?.addEventListener('click', event => {
  if (event.target.closest('[data-open-branches]')) openExperimentVersions();
});

/* ---------- Project Map on the Versions page (metro map) ---------- */

const projectMapLive = document.querySelector('#projectMapLive');
const exampleProjectMap = document.querySelector('#versions .branch-canvas');
const projectMapPill = document.querySelector('#versions .visual-panel .demo-pill');
const projectMapPillExample = projectMapPill?.innerHTML;

// Line colours: index 0 is always main. They read well in dark and light mode.
const MAP_COLORS = ['#8977df', '#2fa57c', '#e07a5f', '#d99a2b', '#4f8fd6', '#cf5f97'];
const MAP_STEP = 40;        // space between Save Points (left to right = older to newer)
const MAP_LANE = 52;        // space between lanes (rows), with room for labels above dots
const MAP_PAD_LEFT = 56;
const MAP_PAD_TOP = 44;
const MAP_PAD_RIGHT = 200;  // room for the newest name labels

let currentProjectMap = null;

/* Shows the original example drawing (used when no project is open). */
function showExampleProjectMap() {
  if (!projectMapLive) return;
  projectMapLive.hidden = true;
  if (exampleProjectMap) exampleProjectMap.hidden = false;
  if (projectMapPill) projectMapPill.innerHTML = projectMapPillExample;
  currentProjectMap = null;
}

async function refreshProjectMap() {
  if (!projectMapLive || !window.ezgit?.localGitProjectMap || !lastLocalGitStatus) {
    showExampleProjectMap();
    return;
  }
  try {
    const map = await window.ezgit.localGitProjectMap();
    renderProjectMap(map, lastLocalGitStatus.folderName);
  } catch {
    showExampleProjectMap();
  }
}

function mapColor(map, lineIndex) {
  const line = map.lines[lineIndex];
  return MAP_COLORS[(line ? line.colorIndex : 0) % MAP_COLORS.length];
}

/* Builds the SVG path for one connection between two Save Points. */
function projectMapEdgePath(edge, x, y) {
  const curve = (x1, y1, x2, y2) => {
    const middle = (x1 + x2) / 2;
    return ` C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`;
  };
  let cx = x(edge.from.row);
  let cy = y(edge.from.col);
  const tx = x(edge.to.row);
  const ty = y(edge.to.col);
  let path = `M${cx} ${cy}`;
  if (edge.to.row - edge.from.row <= 1) return path + curve(cx, cy, tx, ty);

  let row = edge.from.row;
  if (edge.lane !== edge.from.col) {       // a combine: bend into the other lane first
    row += 1;
    path += curve(cx, cy, x(row), y(edge.lane));
    cx = x(row);
    cy = y(edge.lane);
  }
  const endRow = edge.to.col !== edge.lane ? edge.to.row - 1 : edge.to.row;
  if (endRow > row) {                      // run along the lane
    cx = x(endRow);
    path += ` L${cx} ${cy}`;
  }
  if (cx !== tx || cy !== ty) path += curve(cx, cy, tx, ty);  // bend into the Save Point's lane
  return path;
}

/* Label text, e.g. "main", "main on GitHub" or "teammate-idea · GitHub only". */
function projectMapLabel(ref, localNames) {
  let name = ref.name;
  if (ref.kind === 'github') {
    const shortName = ref.name.slice(ref.name.indexOf('/') + 1);
    name = localNames.has(shortName) ? `${shortName} on GitHub` : `${shortName} · GitHub only`;
  }
  return name.length > 30 ? name.slice(0, 29) + '…' : name;
}

/* True when something is drawn in this lane within 3 spots to the right of a Save Point. */
function projectMapRightIsBusy(map, commit) {
  const near = row => row < commit.row && row >= commit.row - 3;
  if (map.commits.some(other => other.col === commit.col && near(other.row))) return true;
  return map.edges.some(edge => {
    if (edge.lane !== commit.col) return false;
    const start = edge.from.row + (edge.lane !== edge.from.col ? 1 : 0);
    const end = edge.to.col !== edge.lane ? edge.to.row - 1 : edge.to.row;
    return start < commit.row && end >= commit.row - 3;
  });
}

function renderProjectMap(map, folderName) {
  currentProjectMap = map;
  if (exampleProjectMap) exampleProjectMap.hidden = true;
  projectMapLive.hidden = false;
  if (projectMapPill) projectMapPill.innerHTML = `<span></span> Your project: ${escapeLocalGit(folderName)}`;

  if (!map.commits.length) {
    projectMapLive.innerHTML = '<div class="project-map-details">This project has no Save Points yet. Create your first Save Point on the Projects page to start your map.</div>';
    return;
  }

  const count = map.commits.length;
  const x = row => MAP_PAD_LEFT + (count - 1 - row) * MAP_STEP;
  const y = col => MAP_PAD_TOP + col * MAP_LANE;
  const width = MAP_PAD_LEFT + (count - 1) * MAP_STEP + MAP_PAD_RIGHT;
  const height = MAP_PAD_TOP * 2 + (map.laneCount - 1) * MAP_LANE;

  const edges = map.edges.map(edge => `
    <path d="${projectMapEdgePath(edge, x, y)}" fill="none" stroke="${mapColor(map, edge.line)}" stroke-width="3"
      stroke-linecap="round" ${edge.onlyOnGitHub ? 'stroke-dasharray="6 5"' : ''} ${edge.offMap ? 'opacity="0.35"' : ''}/>`).join('');

  const dots = map.commits.map(commit => {
    const color = mapColor(map, commit.line);
    const radius = commit.isHead ? 8 : 6;
    const fill = commit.onlyOnGitHub ? 'var(--surface)' : color;
    const stroke = commit.onlyOnGitHub ? color : 'var(--surface)';
    return `
      <circle class="map-dot" data-hash="${commit.hash}" cx="${x(commit.row)}" cy="${y(commit.col)}" r="${radius}"
        fill="${fill}" stroke="${stroke}" stroke-width="${commit.onlyOnGitHub ? 2.5 : 3}">
        <title>${escapeLocalGit(commit.message)} — ${escapeLocalGit(commit.author)}, ${escapeLocalGit(commit.date)}</title>
      </circle>`;
  }).join('');

  // Name labels sit to the right of a Save Point, or above it when the line continues there.
  const localNames = new Set(map.commits.flatMap(commit => commit.refs.filter(ref => ref.kind === 'local').map(ref => ref.name)));
  const labels = map.commits.filter(commit => commit.refs.length).map(commit => {
    const color = mapColor(map, commit.line);
    const above = projectMapRightIsBusy(map, commit);
    const centerY = above ? y(commit.col) - 24 : y(commit.col);
    let labelX = above ? x(commit.row) - 10 : x(commit.row) + 14;
    return commit.refs.map(ref => {
      const text = projectMapLabel(ref, localNames);
      const labelWidth = Math.round(text.length * 6.8 + 18);
      const isHere = ref.isCurrent;
      const pill = `
        <g>
          <rect x="${labelX}" y="${centerY - 11}" width="${labelWidth}" height="22" rx="11"
            fill="${color}" fill-opacity="${isHere ? 1 : 0.16}"/>
          <text class="map-label" x="${labelX + labelWidth / 2}" y="${centerY + 4}" text-anchor="middle"
            fill="${isHere ? '#ffffff' : color}">${escapeLocalGit(text)}</text>
        </g>`;
      labelX += labelWidth + 6;
      return pill;
    }).join('');
  }).join('');

  projectMapLive.innerHTML = `
    <div class="project-map-scroll">
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img"
        aria-label="Map of the Experiment Versions and Save Points in ${escapeLocalGit(folderName)}">
        ${edges}${dots}${labels}
      </svg>
    </div>
    <div class="project-map-legend">
      <span>● Each dot is a Save Point. Click one for details.</span>
      <span>Solid label: the Experiment Version you are on</span>
      <span>Dashed line: only on GitHub</span>
      <span>Lines joining: changes were combined</span>
    </div>
    ${map.truncated ? `<div class="project-map-legend"><span>Showing the newest ${map.limit} Save Points. Older ones continue to the left.</span></div>` : ''}
    <div class="project-map-details" id="projectMapDetails">Click a Save Point on the map to see what it saved.</div>`;

  // Start at the newest Save Points (the right-hand end).
  const scroller = projectMapLive.querySelector('.project-map-scroll');
  scroller.scrollLeft = scroller.scrollWidth;
}

projectMapLive?.addEventListener('click', event => {
  const dot = event.target.closest('.map-dot');
  if (!dot || !currentProjectMap) return;
  const commit = currentProjectMap.commits.find(item => item.hash === dot.dataset.hash);
  if (!commit) return;
  projectMapLive.querySelectorAll('.map-dot.selected').forEach(item => item.classList.remove('selected'));
  dot.classList.add('selected');

  const localNames = new Set(currentProjectMap.commits.flatMap(item => item.refs.filter(ref => ref.kind === 'local').map(ref => ref.name)));
  const names = commit.refs.map(ref => projectMapLabel(ref, localNames)).join(', ');
  const lineName = currentProjectMap.lines[commit.line]?.name;
  document.querySelector('#projectMapDetails').innerHTML = `
    <b>"${escapeLocalGit(commit.message)}"</b><br>
    Saved by ${escapeLocalGit(commit.author)}, ${escapeLocalGit(commit.date)} · Save Point ${escapeLocalGit(commit.short)}
    ${lineName ? `<br>On the Experiment Version: ${escapeLocalGit(lineName)}` : ''}
    ${names ? `<br>Marked as: ${escapeLocalGit(names)}` : ''}
    ${commit.isHead ? '<br>Your files are at this Save Point right now.' : ''}
    ${commit.onlyOnGitHub ? '<br>This Save Point is only on GitHub. Use Get and switch in Experiment Versions to bring it to your computer.' : ''}`;
});

// Refresh the map when the Versions page is opened.
document.addEventListener('click', event => {
  if (event.target.closest('[data-page="versions"]')) refreshProjectMap();
});

// Close with the X button, a click on the dark background, or the Escape key.
branchModal?.addEventListener('click', event => {
  if (event.target === branchModal || event.target.closest('#closeBranchModal')) closeExperimentVersions();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && branchModal?.classList.contains('open')) closeExperimentVersions();
});
