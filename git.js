// EZGit local project support — open a folder, view changes and create Save Points.
const localGitButton = document.querySelector('#openLocalProject');
const localGitSummary = document.querySelector('#localGitSummary');
const localGitFiles = document.querySelector('#localGitFiles');
const localGitCommit = document.querySelector('#localGitCommit');
const localGitCommitMessage = document.querySelector('#localGitCommitMessage');
const createLocalGitCommit = document.querySelector('#createLocalGitCommit');
const localGitActions = document.querySelector('#localGitActions');
const refreshLocalGit = document.querySelector('#refreshLocalGit');
const localGitSyncInfo = document.querySelector('#localGitSyncInfo');
const pushLocalGit = document.querySelector('#pushLocalGit');

// Beginner-friendly names for each kind of file change.
const localGitStateLabels = {
  modified: 'Changed',
  added: 'New file',
  deleted: 'Removed',
  untracked: 'Not tracked yet',
  renamed: 'Renamed'
};

function localGitMessage(message) {
  localGitSummary.innerHTML = `<div class="local-git-empty">${message}</div>`;
  localGitFiles.innerHTML = '';
  localGitCommit.hidden = true;
  showUploadState(null);
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/* Shows how this project compares with GitHub, and whether Upload Changes is available.
   Pass null to hide everything (for example when no Git project is open). */
function showUploadState(result) {
  pushLocalGit.hidden = true;
  localGitSyncInfo.textContent = '';
  if (!result || !result.isRepo) return;

  if (result.noCommits) {
    localGitSyncInfo.textContent = 'Create your first Save Point. After that you can upload it to GitHub.';
    return;
  }
  if (result.detached) {
    localGitSyncInfo.textContent = 'You are not on an Experiment Version right now, so uploading is turned off.';
    return;
  }
  if (!result.hasRemote) {
    localGitSyncInfo.textContent = 'This project is not linked to GitHub yet, so there is nowhere to upload to.';
    return;
  }

  const notes = [];
  if (!result.upstream || result.upstreamGone) {
    notes.push('This Experiment Version is not on GitHub yet. Upload Changes will add it.');
    pushLocalGit.hidden = false;
  } else if (result.ahead > 0) {
    notes.push(`${plural(result.ahead, 'Save Point')} waiting to upload.`);
    pushLocalGit.hidden = false;
  } else {
    notes.push('Everything is uploaded to GitHub.');
  }
  if (result.behind > 0) {
    notes.push(`GitHub has ${plural(result.behind, 'newer Save Point')} that ${result.behind === 1 ? 'is' : 'are'} not on your computer yet.`);
  }
  localGitSyncInfo.textContent = notes.join(' ');
}

function escapeLocalGit(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

async function refreshLocalGitStatus() {
  if (!window.ezgit?.localGitStatus) {
    localGitMessage('Local Git is available in the EZGit desktop app.');
    return;
  }

  localGitMessage('Checking this project…');

  try {
    const result = await window.ezgit.localGitStatus();
    // A folder has been chosen, so the "Check project changes" button can be shown.
    localGitActions.hidden = false;

    if (!result.isRepo) {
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
      showUploadState(null);
      return;
    }

    showUploadState(result);

    localGitSummary.innerHTML = `
      <div class="local-git-details">
        <strong>${escapeLocalGit(result.folderName)}</strong>
        <span class="local-git-branch" title="GitHub term: Branch"><i data-lucide="git-branch"></i>Current Experiment Version: ${escapeLocalGit(result.branch)}</span>
        <code>${escapeLocalGit(result.folderPath)}</code>
      </div>`;

    if (!result.files.length) {
      localGitFiles.innerHTML = '<div class="local-git-empty-state">Your project is clean. There are no uncommitted changes.</div>';
      localGitCommit.hidden = true;
    } else {
      localGitFiles.innerHTML = result.files.map(file => `
        <div class="local-git-file">
          <span class="local-git-file-name">${escapeLocalGit(file.path)}</span>
          <span class="local-git-file-state ${escapeLocalGit(file.state)}">${escapeLocalGit(localGitStateLabels[file.state] || file.state)}</span>
        </div>`).join('');
      localGitCommit.hidden = false;
    }

    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    localGitMessage(escapeLocalGit(error.message || 'Could not read this Git project.'));
  }
}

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
      await refreshLocalGitStatus();
    }
  } catch (error) {
    localGitMessage(escapeLocalGit(error.message || 'Could not open that folder.'));
  } finally {
    localGitButton.disabled = false;
    localGitButton.innerHTML = '<i data-lucide="folder-open"></i> Open project folder';
    if (window.lucide) window.lucide.createIcons();
  }
});

// Re-read the project's changes (for example after editing files in VS Code).
refreshLocalGit?.addEventListener('click', () => {
  refreshLocalGitStatus();
});

// Upload Changes (GitHub term: Push). Only says "uploaded" when Git reports success.
pushLocalGit?.addEventListener('click', async () => {
  if (!window.ezgit?.localGitPush) {
    showToast('Uploading is available in the EZGit desktop app.');
    return;
  }

  pushLocalGit.disabled = true;
  refreshLocalGit.disabled = true;
  pushLocalGit.innerHTML = '<i data-lucide="loader-circle"></i> Uploading…';
  if (window.lucide) window.lucide.createIcons();

  try {
    const result = await window.ezgit.localGitPush();
    showToast(result.message);
  } catch (error) {
    showToast(error.message || 'Could not upload your changes.');
  } finally {
    pushLocalGit.disabled = false;
    refreshLocalGit.disabled = false;
    pushLocalGit.innerHTML = '<i data-lucide="upload"></i> Upload Changes';
    await refreshLocalGitStatus();
  }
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

  createLocalGitCommit.disabled = true;
  createLocalGitCommit.innerHTML = '<i data-lucide="loader-circle"></i> Saving…';
  if (window.lucide) window.lucide.createIcons();

  try {
    const result = await window.ezgit.localGitCommit(message);
    localGitCommitMessage.value = '';
    showToast('Save Point created successfully!');
    await refreshLocalGitStatus();
  } catch (error) {
    showToast(error.message || 'Could not create this Save Point.');
  } finally {
    createLocalGitCommit.disabled = false;
    createLocalGitCommit.innerHTML = '<i data-lucide="git-commit-horizontal"></i> Create Save Point';
    if (window.lucide) window.lucide.createIcons();
  }
});

localGitCommitMessage?.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    createLocalGitCommit?.click();
  }
});
