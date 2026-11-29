// EZGit local project support — open a folder, view changes and create Save Points.
const localGitButton = document.querySelector('#openLocalProject');
const localGitSummary = document.querySelector('#localGitSummary');
const localGitFiles = document.querySelector('#localGitFiles');
const localGitCommit = document.querySelector('#localGitCommit');
const localGitCommitMessage = document.querySelector('#localGitCommitMessage');
const createLocalGitCommit = document.querySelector('#createLocalGitCommit');

function localGitMessage(message) {
  localGitSummary.innerHTML = `<div class="local-git-empty">${message}</div>`;
  localGitFiles.innerHTML = '';
  localGitCommit.hidden = true;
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

    if (!result.isRepo) {
      localGitSummary.innerHTML = `
        <div class="local-git-details">
          <strong>${escapeLocalGit(result.folderName)}</strong>
          <code>${escapeLocalGit(result.folderPath)}</code>
        </div>`;
      localGitFiles.innerHTML = `
        <div class="local-git-empty-state">
          This folder is not a Git project yet. It may be a normal folder, or Git has not been set up in it.
          We can add Git initialization as a later feature.
        </div>`;
      localGitCommit.hidden = true;
      return;
    }

    localGitSummary.innerHTML = `
      <div class="local-git-details">
        <strong>${escapeLocalGit(result.folderName)}</strong>
        <span class="local-git-branch"><i data-lucide="git-branch"></i>${escapeLocalGit(result.branch)}</span>
        <code>${escapeLocalGit(result.folderPath)}</code>
      </div>`;

    if (!result.files.length) {
      localGitFiles.innerHTML = '<div class="local-git-empty-state">Your project is clean. There are no uncommitted changes.</div>';
      localGitCommit.hidden = true;
    } else {
      localGitFiles.innerHTML = result.files.map(file => `
        <div class="local-git-file">
          <span class="local-git-file-name">${escapeLocalGit(file.path)}</span>
          <span class="local-git-file-state ${escapeLocalGit(file.state)}">${escapeLocalGit(file.state)}</span>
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
