// Detect whether EZGit is running as a desktop app or website

const EZGIT_ENVIRONMENT = {
  isDesktop: Boolean(window.ezgit),
  isWeb: !window.ezgit
};

console.log(
  'EZGit environment:',
  EZGIT_ENVIRONMENT.isDesktop ? 'Desktop App' : 'Web Version'
);
const projects = [];

const lessons = [
  {name:'Project Box',original:'Repository',icon:'folder',description:'A home for all the files that belong to one project.',example:'Think of it like one labelled box. Your code, pictures and project history all stay together.'},
  {name:'Save Point',original:'Commit',icon:'bookmark-check',description:'A snapshot of your project at a moment in time.',example:'Like saving a game. If you make a mess later, you can look back at this saved moment.'},
  {name:'Experiment Version',original:'Branch',icon:'git-branch',description:'A separate path where you can try an idea.',example:'Keep your original project safe while you test a new design or feature on a separate path.'},
  {name:'Copy Project',original:'Fork',icon:'copy',description:'Your own copy of someone else’s project.',example:'Like making a photocopy of a recipe. You can change your copy without changing theirs.'},
  {name:'Ask if you can edit',original:'Pull Request',icon:'messages-square',description:'A friendly request for someone to review your changes.',example:'Show what you changed, explain why, and ask the project owner if they would like to include it.'},
  {name:'Combine All',original:'Merge',icon:'git-merge',description:'Bring changes from one version into another.',example:'When your experiment is ready, combine the changes you want to keep with the main version.'},
  {name:'Upload Changes',original:'Push',icon:'cloud-upload',description:'Send your saved changes to the online project.',example:'Your latest save points move from your computer up to GitHub, so the online copy gets updated.'},
  {name:'Load Changes',original:'Pull',icon:'cloud-download',description:'Bring online updates down to your computer.',example:'If the online project has new work, pull brings those updates into your local copy.'},
  {name:'Check for Updates',original:'Fetch',icon:'refresh-cw',description:'See whether the online project has new changes.',example:'It checks for updates without combining them into your work yet.'}
];

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const pageNames = {
  home:'Overview',
  projects:'Projects',
  versions:'Versions',
  activity:'History',
  favourites:'Favourites',
  learn:'Learn GitHub',
  requests:'Review changes',
  settings:'Settings'
};

let currentUser = null;
let activeRepo = null;
let activeRepoTab = 'commits';
let loginTimer = null;

function refreshIcons(){
  if(window.lucide) window.lucide.createIcons();
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  }[char]));
}

function showToast(message){
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');

  window.setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

function goToPage(id){
  if(!pageNames[id]) return;

  $$('.page').forEach(section => {
    section.classList.toggle('show', section.id === id);
  });

  $$('.nav-item[data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === id);
  });

  $('#crumb').textContent = pageNames[id];

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });
}

// THEME

function setTheme(dark){
  const useDark = Boolean(dark);

  document.body.classList.toggle('dark', useDark);

  document.documentElement.style.colorScheme =
    useDark ? 'dark' : 'light';

  document.documentElement.dataset.theme =
    useDark ? 'dark' : 'light';

  $('#theme').innerHTML =
    `<i data-lucide="${useDark ? 'sun' : 'moon'}"></i>`;

  $('#theme').setAttribute(
    'aria-label',
    useDark ? 'Switch to light mode' : 'Switch to dark mode'
  );

  $('#lightMode')?.classList.toggle('selected', !useDark);
  $('#darkMode')?.classList.toggle('selected', useDark);

  try {
    localStorage.setItem(
      'ezgit-theme',
      useDark ? 'dark' : 'light'
    );
  } catch {}

  refreshIcons();
}

$('#theme')?.addEventListener('click', () => {
  setTheme(!document.body.classList.contains('dark'));
});

$('#lightMode')?.addEventListener('click', () => setTheme(false));
$('#darkMode')?.addEventListener('click', () => setTheme(true));

let savedTheme = 'dark';

try {
  savedTheme = localStorage.getItem('ezgit-theme') || 'dark';
} catch {}

setTheme(savedTheme !== 'light');

// PROJECT CARDS

function projectCard(repo){
  const language = repo.language || 'Other';

  const description =
    repo.description || 'A GitHub project without a description yet.';

  const updated = new Date(repo.updated_at).toLocaleDateString(
    undefined,
    {
      month: 'short',
      day: 'numeric'
    }
  );

  const fullName = `${repo.owner.login}/${repo.name}`;

  return `
    <article
      class="project-card"
      data-real-repo="true"
      data-name="${escapeHtml(repo.name.toLowerCase())}"
      data-language="${escapeHtml(language)}"
      data-repo-fullname="${escapeHtml(fullName)}"
    >
      <div class="project-cover cover-3">
        <div class="cover-art">
          <i data-lucide="folder-git-2"></i>
        </div>

        <span class="repo-private">
          ${repo.private ? 'Private' : 'Public'}
        </span>
      </div>

      <div class="project-meta">
        <h3>${escapeHtml(repo.name)}</h3>
        <span class="language-tag">${escapeHtml(language)}</span>
      </div>

      <p class="project-desc">
        ${escapeHtml(description)}
      </p>

      <div class="project-foot">
        <span>
          <i data-lucide="clock-3"></i>
          Updated ${updated}
        </span>

        <span>
          <i data-lucide="star"></i>
          ${repo.stargazers_count}
        </span>
      </div>
    </article>
  `;
}

function renderRepositories(repos){
  projects.splice(0, projects.length, ...repos);

  const markup = repos.map(projectCard).join('');

  $('#homeCards').innerHTML =
    repos.slice(0, 3).map(projectCard).join('');

  $('#allCards').innerHTML = markup ||
    `
      <div class="empty-state">
        <h3>No repositories found</h3>
        <p>There are no repositories available for this account.</p>
      </div>
    `;

  $('#favCards').innerHTML =
    `
      <div class="empty-state">
        <h3>Favourites are coming next</h3>
        <p>Your real GitHub repositories are connected. Favourite syncing is the next feature.</p>
      </div>
    `;

  $('#repoCount').textContent =
    String(repos.length).padStart(2, '0');

  $('#navProjectCount').textContent = repos.length;
  $('#resultCount').textContent = `${repos.length} repositories`;
  $('#favCount').textContent = '—';

  refreshIcons();
}

// GITHUB CONNECTION STATUS

function setConnectionUI(connected, user){
  currentUser = user || null;

  const label = $('#connectionLabel');
  const area = $('#connectionArea');
  const connect = $('#connectGithub');
  const disconnect = $('#disconnectGithub');
  const avatar = $('.top-avatar');
  const mini = $('.profile-mini');

  if(connected && user){
    label.textContent = `Connected as @${user.login}`;

    area.classList.add('connected');

    connect.hidden = true;
    disconnect.hidden = false;

    if(avatar){
      avatar.innerHTML = `
        <img
          src="${escapeHtml(user.avatar_url)}"
          alt=""
          style="width:100%;height:100%;object-fit:cover;border-radius:13px"
        >
      `;
    }

    if(mini){
      mini.querySelector('b').textContent =
        user.name || user.login;

      mini.querySelector('.profile-details > span').textContent =
        `@${user.login}`;

      mini.querySelector('.avatar').innerHTML = `
        <img
          src="${escapeHtml(user.avatar_url)}"
          alt=""
          style="width:100%;height:100%;object-fit:cover;border-radius:13px"
        >
      `;
    }

    $('#apiResult').textContent =
      `Connected to GitHub as @${user.login}. Your authorised repositories are shown above.`;

  } else {
    label.textContent = 'Not connected';

    area.classList.remove('connected');

    connect.hidden = false;
    disconnect.hidden = true;

    if(avatar) avatar.textContent = 'W';

    if(mini){
      mini.querySelector('b').textContent = 'Welcome back';
      mini.querySelector('.profile-details > span').textContent = 'Your workspace';
      mini.querySelector('.avatar').textContent = 'W';
    }

    $('#apiResult').textContent =
      'Connect your GitHub account to load your repositories.';

    renderRepositories([]);
  }

  // Update the profile menu if it is already open.
  if($('#ezgitProfileMenu')?.classList.contains('open')){
    closeProfileMenu();
  }
}

// GITHUB API

async function github(path){
  if(!window.ezgit?.githubRequest){
    throw new Error(
      'GitHub integration is available in the EZGit desktop app. Please launch it with npm run desktop:dev.'
    );
  }

  return window.ezgit.githubRequest(path);
}

async function loadGithubData(){
  try {
    const repos = await github(
      '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member'
    );

    renderRepositories(repos);

    $('#apiResult').textContent =
      `Showing ${repos.length} repositories from your GitHub account.`;

    const recent = [];

    for(const repo of repos.slice(0, 3)){
      recent.push({
        name: repo.full_name,
        updated: repo.updated_at
      });
    }

    $('#timeline').innerHTML = recent.map(item => `
      <div class="activity-item">
        <div class="activity-symbol">
          <i data-lucide="folder-git-2"></i>
        </div>

        <div class="activity-copy">
          <b>${escapeHtml(item.name)}</b>
          <span>Repository updated</span>
        </div>

        <time class="activity-time">
          ${new Date(item.updated).toLocaleDateString()}
        </time>
      </div>
    `).join('') || '<p>No recent repository activity found.</p>';

    $('#allTimeline').innerHTML = recent.map(item => `
      <div class="history-item">
        <div class="history-icon">
          <i data-lucide="folder-git-2"></i>
        </div>

        <div class="history-copy">
          <b>${escapeHtml(item.name)}</b>
          <p>Repository updated</p>
        </div>

        <time>
          ${new Date(item.updated).toLocaleDateString()}
        </time>
      </div>
    `).join('');

    refreshIcons();

  } catch(error){
    $('#apiResult').textContent = error.message;
    showToast(error.message);
  }
}

async function refreshAuth(){
  try {
    const status = await window.ezgit.authStatus();

    setConnectionUI(status.connected, status.user);

    if(status.connected){
      await loadGithubData();
    } else if(status.expired){
      showToast('Your GitHub session expired. Please connect again.');
    }

  } catch(error){
    setConnectionUI(false, null);
    showToast(error.message);
  }
}

// CENTRED GITHUB SIGN-IN POPUP

function ensureGithubModal(){
  if($('#githubAuthModal')) return;

  const styles = `
    #githubAuthModal {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: none;
      place-items: center;
      padding: 22px;
      background: rgba(12,10,19,.76);
      backdrop-filter: blur(10px);
    }

    #githubAuthModal.open {
      display: grid;
    }

    #githubAuthModal .auth-card {
      position: relative;
      width: min(100%, 470px);
      padding: 34px;
      border: 1px solid rgba(180,158,255,.24);
      border-radius: 26px;
      background: var(--panel,#292638);
      color: var(--ink,#f5f1ff);
      box-shadow: 0 28px 100px rgba(0,0,0,.48);
      text-align: center;
      animation: authPop .2s ease-out;
    }

    #githubAuthModal .auth-close {
      position: absolute;
      right: 16px;
      top: 16px;
      width: 36px;
      height: 36px;
      border: 0;
      border-radius: 50%;
      background: rgba(160,145,190,.13);
      color: inherit;
      cursor: pointer;
      display: grid;
      place-items: center;
    }

    #githubAuthModal .auth-symbol {
      width: 62px;
      height: 62px;
      margin: 4px auto 18px;
      border-radius: 20px;
      display: grid;
      place-items: center;
      background: rgba(151,125,255,.17);
      color: #b6a1ff;
    }

    #githubAuthModal .auth-eyebrow {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.5px;
      color: #a995ed;
    }

    #githubAuthModal h2 {
      margin: 10px 0 8px;
      font-size: 25px;
      line-height: 1.25;
    }

    #githubAuthModal .auth-description {
      margin: 0 auto;
      color: var(--muted,#b7aecb);
      font-size: 14px;
      line-height: 1.65;
      max-width: 350px;
    }

    #githubAuthModal .auth-code {
      margin: 24px 0 12px;
      padding: 18px 12px;
      border: 1px dashed rgba(174,151,255,.48);
      border-radius: 17px;
      background: rgba(143,119,220,.10);
      font-size: 34px;
      font-weight: 800;
      letter-spacing: 7px;
      color: var(--ink,#fff);
      user-select: all;
    }

    #githubAuthModal .auth-copy {
      width: 100%;
      justify-content: center;
      margin-bottom: 15px;
    }

    #githubAuthModal .auth-copy:disabled {
      opacity: .55;
      cursor: not-allowed;
    }

    #githubAuthModal .auth-status {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      color: var(--muted,#b7aecb);
      font-size: 13px;
      min-height: 22px;
    }

    #githubAuthModal .auth-status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #a995ed;
      box-shadow: 0 0 0 4px rgba(169,149,237,.12);
      flex-shrink: 0;
    }

    #githubAuthModal .auth-foot {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid rgba(170,155,195,.16);
      font-size: 12px;
      line-height: 1.6;
      color: var(--muted,#b7aecb);
    }

    #githubAuthModal .auth-foot strong {
      color: var(--ink,#fff);
    }

    @keyframes authPop {
      from {
        opacity: 0;
        transform: translateY(8px) scale(.98);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    @media(max-width:520px) {
      #githubAuthModal .auth-card {
        padding: 28px 20px;
      }

      #githubAuthModal .auth-code {
        font-size: 28px;
        letter-spacing: 5px;
      }
    }
  `;

  const style = document.createElement('style');
  style.id = 'githubAuthModalStyles';
  style.textContent = styles;
  document.head.appendChild(style);

  const modal = document.createElement('div');

  modal.id = 'githubAuthModal';

  modal.innerHTML = `
    <article
      class="auth-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="githubAuthTitle"
    >
      <button
        class="auth-close"
        id="githubAuthClose"
        aria-label="Close sign-in window"
      >
        <i data-lucide="x"></i>
      </button>

      <div class="auth-symbol">
        <i data-lucide="github" style="width:30px;height:30px"></i>
      </div>

      <div class="auth-eyebrow">
        SECURE GITHUB CONNECTION
      </div>

      <h2 id="githubAuthTitle">
        Connect your GitHub
      </h2>

      <p class="auth-description" id="githubAuthDescription">
        Preparing your secure sign-in code.
        This window will show you exactly what to do.
      </p>

      <div class="auth-code" id="githubAuthCode">
        •••• ••••
      </div>

      <button
        class="button-primary auth-copy"
        id="githubAuthCopy"
        disabled
      >
        <i data-lucide="copy"></i>
        Copy code
      </button>

      <div class="auth-status" id="githubAuthStatus">
        <span class="auth-status-dot"></span>
        <span>Starting secure sign-in…</span>
      </div>

      <div class="auth-foot">
        1. Copy the code above.<br>
        2. Enter it on the GitHub page that opens.<br>
        3. Review and approve <strong>EZGit</strong>.
      </div>
    </article>
  `;

  document.body.appendChild(modal);

  $('#githubAuthClose').addEventListener(
    'click',
    closeGithubModal
  );

  modal.addEventListener('click', event => {
    if(event.target === modal){
      closeGithubModal();
    }
  });

  $('#githubAuthCopy').addEventListener('click', async () => {
    const code = $('#githubAuthCode').textContent.trim();

    try {
      await navigator.clipboard.writeText(code);
      showToast('Sign-in code copied. Paste it on GitHub.');
    } catch {
      const field = document.createElement('textarea');

      field.value = code;

      document.body.appendChild(field);
      field.select();

      document.execCommand('copy');

      field.remove();

      showToast('Sign-in code copied. Paste it on GitHub.');
    }
  });

  refreshIcons();
}

function openGithubModal(){
  ensureGithubModal();

  $('#githubAuthModal').classList.add('open');

  $('#githubAuthCode').textContent = '•••• ••••';
  $('#githubAuthCopy').disabled = true;

  $('#githubAuthStatus').innerHTML = `
    <span class="auth-status-dot"></span>
    <span>Starting secure sign-in…</span>
  `;

  $('#githubAuthDescription').textContent =
    'Preparing your secure sign-in code. This window will show you exactly what to do.';
}

function closeGithubModal(){
  $('#githubAuthModal')?.classList.remove('open');
}

function updateGithubModal(session){
  $('#githubAuthCode').textContent = session.user_code;

  $('#githubAuthCopy').disabled = false;

  $('#githubAuthDescription').textContent =
    'Enter this one-time code on GitHub to approve EZGit. The GitHub page should have opened in your browser.';

  $('#githubAuthStatus').innerHTML = `
    <span class="auth-status-dot"></span>
    <span>Waiting for your approval on GitHub…</span>
  `;

  refreshIcons();
}

function setGithubModalStatus(message){
  const status = $('#githubAuthStatus');

  if(status){
    status.innerHTML = `
      <span class="auth-status-dot"></span>
      <span>${escapeHtml(message)}</span>
    `;
  }
}

// GITHUB DEVICE LOGIN

async function connectGithub(){
  const button = $('#connectGithub');

  if(loginTimer){
    showToast('A GitHub sign-in is already in progress.');
    openGithubModal();
    return;
  }

  openGithubModal();

  button.disabled = true;
  button.textContent = 'Waiting for GitHub approval…';

  try {
    const session = await window.ezgit.startLogin();

    if(!session?.user_code || !session?.device_code){
      throw new Error(
        'GitHub did not return a sign-in code. Please try again.'
      );
    }

    updateGithubModal(session);

    $('#apiResult').textContent =
      'GitHub sign-in is waiting for your approval.';

    window.ezgit.openExternal(session.verification_uri)
      .catch(error => {
        setGithubModalStatus(
          'Your code is ready. Please open github.com/login/device manually.'
        );

        showToast(
          `Could not open GitHub automatically: ${error.message}`
        );
      });

    const startedAt = Date.now();

    let interval = (session.interval || 5) * 1000;

    const resetButton = () => {
      button.disabled = false;

      button.innerHTML =
        '<i data-lucide="github"></i> Connect GitHub';

      refreshIcons();
    };

    const poll = async () => {
      if(Date.now() - startedAt >= session.expires_in * 1000){
        loginTimer = null;

        resetButton();

        setGithubModalStatus(
          'This code has expired. Close this window and try again.'
        );

        showToast('Sign-in code expired. Please try again.');

        return;
      }

      try {
        const result = await window.ezgit.pollLogin(
          session.device_code
        );

        if(result.status === 'complete'){
          loginTimer = null;

          resetButton();

          setGithubModalStatus(
            'Connected! Loading your GitHub repositories…'
          );

          await refreshAuth();

          window.setTimeout(closeGithubModal, 900);

          showToast('GitHub connected successfully!');

          return;
        }

        if(result.status === 'slow_down'){
          interval += 5000;
        }

        if(
          result.status === 'expired' ||
          result.status === 'denied'
        ){
          loginTimer = null;

          resetButton();

          setGithubModalStatus(
            result.status === 'denied'
              ? 'You declined the GitHub authorization.'
              : 'This code has expired. Please try again.'
          );

          showToast(
            result.status === 'denied'
              ? 'GitHub sign-in was cancelled.'
              : 'Sign-in code expired. Please try again.'
          );

          return;
        }

        loginTimer = window.setTimeout(poll, interval);

      } catch(error){
        loginTimer = null;

        resetButton();

        setGithubModalStatus(
          'We could not check the authorization. Please try again.'
        );

        showToast(error.message);
      }
    };

    loginTimer = window.setTimeout(poll, interval);

  } catch(error){
    button.disabled = false;

    button.innerHTML =
      '<i data-lucide="github"></i> Connect GitHub';

    setGithubModalStatus(
      error.message || 'Unable to start GitHub sign-in.'
    );

    $('#githubAuthCode').textContent = 'Not available';

    showToast(error.message);

    refreshIcons();
  }
}

$('#connectGithub').addEventListener(
  'click',
  connectGithub
);

// PROFILE MENU

function ensureProfileMenu(){
  if($('#ezgitProfileMenu')) return;

  const style = document.createElement('style');
  style.id = 'ezgitProfileMenuStyles';
  style.textContent = `
    #ezgitProfileMenu {
      position: fixed;
      z-index: 1100;
      width: 250px;
      padding: 9px;
      border: 1px solid var(--line);
      border-radius: 16px;
      background: var(--surface);
      color: var(--ink);
      box-shadow: 0 14px 38px rgba(0,0,0,.22);
      display: none;
    }

    #ezgitProfileMenu.open {
      display: block;
    }

    #ezgitProfileMenu .profile-menu-heading {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px;
      border-bottom: 1px solid var(--line);
      margin-bottom: 6px;
    }

    #ezgitProfileMenu .profile-menu-heading img,
    #ezgitProfileMenu .profile-menu-avatar {
      width: 38px;
      height: 38px;
      flex: 0 0 38px;
      border-radius: 12px;
      object-fit: cover;
    }

    #ezgitProfileMenu .profile-menu-avatar {
      display: grid;
      place-items: center;
      background: var(--surface-soft);
      color: var(--ink);
      font-weight: 800;
    }

    #ezgitProfileMenu .profile-menu-heading div {
      display: grid;
      min-width: 0;
      gap: 3px;
    }

    #ezgitProfileMenu .profile-menu-heading b {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 13px;
    }

    #ezgitProfileMenu .profile-menu-heading small {
      color: var(--muted);
      font-size: 12px;
    }

    #ezgitProfileMenu button {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 40px;
      padding: 9px 10px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: var(--ink);
      text-align: left;
      font: inherit;
      font-size: 13px;
      cursor: pointer;
      box-shadow: none !important;
      transform: none !important;
    }

    #ezgitProfileMenu button:hover {
      background: var(--surface-soft);
    }

    #ezgitProfileMenu button svg {
      width: 16px;
      height: 16px;
      flex: 0 0 16px;
      color: var(--muted);
    }

    #ezgitProfileMenu button.disconnect {
      color: #df7892;
    }

    #ezgitProfileMenu button.disconnect svg {
      color: #df7892;
    }
  `;

  document.head.appendChild(style);

  const menu = document.createElement('div');
  menu.id = 'ezgitProfileMenu';
  menu.setAttribute('role', 'menu');

  menu.innerHTML = `
    <div class="profile-menu-heading" id="profileMenuHeading"></div>

    <button type="button" id="profileMenuGithub" role="menuitem">
      <i data-lucide="external-link"></i>
      <span>Open GitHub profile</span>
    </button>

    <button type="button" id="profileMenuConnect" role="menuitem">
      <i data-lucide="github"></i>
      <span>Connect GitHub</span>
    </button>

    <button type="button" id="profileMenuDisconnect" class="disconnect" role="menuitem">
      <i data-lucide="log-out"></i>
      <span>Disconnect GitHub</span>
    </button>
  `;

  document.body.appendChild(menu);

  $('#profileMenuGithub').addEventListener('click', () => {
    if(!currentUser) return;

    window.ezgit.openExternal(
      `https://github.com/${encodeURIComponent(currentUser.login)}`
    );

    closeProfileMenu();
  });

  $('#profileMenuConnect').addEventListener('click', () => {
    closeProfileMenu();
    $('#connectGithub').click();
  });

  $('#profileMenuDisconnect').addEventListener('click', () => {
    closeProfileMenu();
    $('#disconnectGithub').click();
  });

  refreshIcons();
}

function openProfileMenu(trigger){
  ensureProfileMenu();

  const menu = $('#ezgitProfileMenu');
  const heading = $('#profileMenuHeading');
  const connected = Boolean(currentUser);

  if(connected){
    heading.innerHTML = `
      <img src="${escapeHtml(currentUser.avatar_url || '')}" alt="">
      <div>
        <b>${escapeHtml(currentUser.name || currentUser.login)}</b>
        <small>@${escapeHtml(currentUser.login)} · Connected</small>
      </div>
    `;
  } else {
    heading.innerHTML = `
      <span class="profile-menu-avatar">W</span>
      <div>
        <b>Your workspace</b>
        <small>Not connected to GitHub</small>
      </div>
    `;
  }

  $('#profileMenuGithub').hidden = !connected;
  $('#profileMenuConnect').hidden = connected;
  $('#profileMenuDisconnect').hidden = !connected;

  menu.classList.add('open');

  const rect = trigger.getBoundingClientRect();
  const menuWidth = 250;
  const menuHeight = menu.offsetHeight || 170;
  const gap = 8;

  let left = rect.right - menuWidth;
  let top = rect.bottom + gap;

  if(left < 12) left = 12;

  if(left + menuWidth > window.innerWidth - 12){
    left = window.innerWidth - menuWidth - 12;
  }

  if(top + menuHeight > window.innerHeight - 12){
    top = rect.top - menuHeight - gap;
  }

  if(top < 12) top = 12;

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  refreshIcons();
}

function closeProfileMenu(){
  $('#ezgitProfileMenu')?.classList.remove('open');
}

function handleProfileClick(event){
  event.preventDefault();
  event.stopPropagation();

  const menu = $('#ezgitProfileMenu');

  if(menu?.classList.contains('open')){
    closeProfileMenu();
  } else {
    openProfileMenu(event.currentTarget);
  }
}

$('#profileConnect')?.addEventListener('click', handleProfileClick);
$('#topProfileConnect')?.addEventListener('click', handleProfileClick);

document.addEventListener('click', event => {
  const menu = $('#ezgitProfileMenu');

  if(!menu || !menu.classList.contains('open')) return;

  if(
    !menu.contains(event.target) &&
    !event.target.closest('.profile-trigger')
  ){
    closeProfileMenu();
  }
});

document.addEventListener('keydown', event => {
  if(event.key === 'Escape'){
    closeProfileMenu();
  }
});

window.addEventListener('resize', closeProfileMenu);

// DISCONNECT GITHUB

$('#disconnectGithub').addEventListener(
  'click',
  async () => {
    if(!confirm('Disconnect your GitHub account from EZGit?')){
      return;
    }

    if(loginTimer){
      clearTimeout(loginTimer);
      loginTimer = null;
    }

    await window.ezgit.logout();

    setConnectionUI(false, null);

    showToast(
      'GitHub disconnected. Your local EZGit data remains.'
    );
  }
);

// REPOSITORY INFORMATION

function relativeDate(value){
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString();
}

async function openRepository(fullName){
  const [owner, name] = fullName.split('/');

  activeRepo = {
    owner,
    name,
    fullName
  };

  activeRepoTab = 'commits';

  $('#repoModalTitle').textContent = name;

  $('#repoModalDescription').textContent =
    `${fullName} · Loading project information…`;

  $('#repoModal').classList.add('open');

  await loadRepoTab('commits');
}

async function loadRepoTab(tab){
  if(!activeRepo) return;

  activeRepoTab = tab;

  $$('[data-repo-tab]').forEach(button => {
    button.classList.toggle(
      'selected',
      button.dataset.repoTab === tab
    );
  });

  const content = $('#repoModalContent');

  content.textContent = 'Loading…';

  const {owner, name} = activeRepo;

  const endpoint =
    tab === 'commits'
      ? 'commits'
      : tab === 'branches'
        ? 'branches'
        : 'pulls?state=all';

  try {
    const items = await github(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=20`
    );

    if(tab === 'commits'){
      content.innerHTML = items.map(item => `
        <div class="repo-data-row">
          <div class="repo-data-icon">
            <i data-lucide="bookmark-check"></i>
          </div>

          <div>
            <b>
              ${escapeHtml(item.commit.message.split('\n')[0])}
            </b>

            <small>
              ${escapeHtml(item.commit.author?.name || item.author?.login || 'Unknown author')}
              · ${relativeDate(item.commit.author?.date)}
            </small>

            <small>
              ${escapeHtml(item.sha.slice(0, 7))}
            </small>
          </div>
        </div>
      `).join('') || '<p>No save points found.</p>';

    } else if(tab === 'branches'){
      content.innerHTML = items.map(item => `
        <div class="repo-data-row">
          <div class="repo-data-icon">
            <i data-lucide="git-branch"></i>
          </div>

          <div>
            <b>${escapeHtml(item.name)}</b>

            <small>
              ${item.protected ? 'Protected branch' : 'Project version'}
            </small>
          </div>
        </div>
      `).join('') || '<p>No experiment versions found.</p>';

    } else {
      content.innerHTML = items.map(item => `
        <div class="repo-data-row">
          <div class="repo-data-icon">
            <i data-lucide="git-pull-request"></i>
          </div>

          <div>
            <b>
              #${item.number} · ${escapeHtml(item.title)}
            </b>

            <small>
              ${escapeHtml(item.user?.login || 'Unknown')}
              · ${escapeHtml(item.state)}
              · ${relativeDate(item.updated_at)}
            </small>

            <a
              href="${escapeHtml(item.html_url)}"
              target="_blank"
              rel="noopener"
              data-open-github
            >
              Open on GitHub ↗
            </a>
          </div>
        </div>
      `).join('') || '<p>No review requests found.</p>';
    }

    $('#repoModalDescription').textContent =
      activeRepo.fullName;

    refreshIcons();

  } catch(error){
    content.textContent = error.message;
  }
}

$$('[data-repo-tab]').forEach(button => {
  button.addEventListener('click', () => {
    loadRepoTab(button.dataset.repoTab);
  });
});

// NAVIGATION AND REPOSITORY CLICKING

document.addEventListener('click', event => {
  const page = event.target.closest('[data-page]');

  if(page){
    event.preventDefault();
    goToPage(page.dataset.page);
  }

  const repo = event.target.closest('[data-repo-fullname]');

  if(repo){
    openRepository(repo.dataset.repoFullname);
  }

  if(
    event.target.closest('#closeRepoModal') ||
    event.target.id === 'repoModal'
  ){
    $('#repoModal').classList.remove('open');
  }

  const link = event.target.closest('[data-open-github]');

  if(link){
    event.preventDefault();
    window.ezgit.openExternal(link.href);
  }
});

// SEARCH

$('#search').addEventListener('input', event => {
  const query = event.target.value.trim().toLowerCase();

  goToPage('projects');

  $$('#allCards .project-card').forEach(card => {
    card.hidden = !card.dataset.name.includes(query);
  });
});

// FILTERS

$$('[data-filter]').forEach(button => {
  button.addEventListener('click', () => {
    $$('[data-filter]').forEach(item => {
      item.classList.toggle('selected', item === button);
    });

    const filter = button.dataset.filter;

    $$('#allCards .project-card').forEach(card => {
      card.hidden =
        filter !== 'all' &&
        card.dataset.language !== filter;
    });
  });
});

$('#addProject')?.addEventListener('click', () => {
  showToast('Connect GitHub to add and view real projects.');
});

$('#addBranch')?.addEventListener('click', () => {
  // git.js provides the Experiment Versions window for the local project.
  if(window.openExperimentVersions){
    window.openExperimentVersions();
    return;
  }
  showToast('Open a local project folder on the Projects page first.');
});

// LEARNING SECTION

function openLesson(original){
  const lesson = lessons.find(
    item => item.original === original
  );

  if(!lesson) return;

  $('#modalName').textContent = lesson.name;

  $('#modalOriginal').textContent =
    `GitHub calls this: ${lesson.original}`;

  $('#modalDesc').textContent = lesson.description;

  $('#modalExample').textContent = lesson.example;

  $('#modalIcon').innerHTML =
    `<i data-lucide="${lesson.icon}"></i>`;

  $('#modal').classList.add('open');

  refreshIcons();
}

document.addEventListener('click', event => {
  const lesson = event.target.closest('[data-lesson]');

  if(lesson){
    openLesson(lesson.dataset.lesson);
  }

  const toast = event.target.closest('[data-toast]');

  if(toast){
    showToast(toast.dataset.toast);
  }

  if(
    event.target.closest('#closeModal,#gotIt') ||
    event.target.id === 'modal'
  ){
    $('#modal').classList.remove('open');
  }
});

$('#learnCards').innerHTML = lessons.map(lesson => `
  <button
    class="learn-card"
    data-lesson="${escapeHtml(lesson.original)}"
  >
    <span class="learn-card-icon">
      <i data-lucide="${lesson.icon}"></i>
    </span>

    <b>${escapeHtml(lesson.name)}</b>

    <small>
      GitHub: ${escapeHtml(lesson.original)}
    </small>

    <p>${escapeHtml(lesson.description)}</p>
  </button>
`).join('');

// EMPTY STATES

function renderEmptyState(){
  $('#homeCards').innerHTML = `
    <div class="empty-state">
      <h3>Your projects will live here</h3>
      <p>Connect GitHub to load your repositories.</p>

      <button class="button-primary" data-page="projects">
        Go to projects
      </button>
    </div>
  `;

  $('#allCards').innerHTML = `
    <div class="empty-state">
      <h3>Connect GitHub to begin</h3>
      <p>Your authorised repositories will appear here.</p>
    </div>
  `;

  $('#favCards').innerHTML = `
    <div class="empty-state">
      <h3>Favourites will appear here</h3>
    </div>
  `;

  $('#timeline').innerHTML =
    '<p>Connect GitHub to see recent project activity.</p>';

  $('#allTimeline').innerHTML =
    '<p>Your real repository activity will appear here.</p>';

  $('#repoCount').textContent = '—';
  $('#favCount').textContent = '—';
  $('#navProjectCount').textContent = '—';
  $('#resultCount').textContent = '0 repositories';
}

// START EZGIT

renderEmptyState();

refreshIcons();

if(window.ezgit){
  refreshAuth();
} else {
  setConnectionUI(false, null);
}