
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

function refreshIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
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

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');

  window.setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

function goToPage(id) {
  if (!pageNames[id]) return;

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

/* THEME */

function setTheme(dark) {
  const useDark = Boolean(dark);

  document.body.classList.toggle('dark', useDark);
  document.documentElement.style.colorScheme = useDark ? 'dark' : 'light';
  document.documentElement.dataset.theme = useDark ? 'dark' : 'light';

  $('#theme').innerHTML = `
    <i data-lucide="${useDark ? 'sun' : 'moon'}"></i>
  `;

  $('#theme').setAttribute(
    'aria-label',
    useDark ? 'Switch to light mode' : 'Switch to dark mode'
  );

  $('#lightMode')?.classList.toggle('selected', !useDark);
  $('#darkMode')?.classList.toggle('selected', useDark);

  try {
    localStorage.setItem('ezgit-theme', useDark ? 'dark' : 'light');
  } catch (error) {
    // Theme still works for this session.
  }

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
} catch (error) {
  savedTheme = 'dark';
}

setTheme(savedTheme !== 'light');

/* GITHUB REPOSITORIES */

function projectCard(repo) {
  const language = repo.language || 'Other';

  const description = repo.description ||
    'A GitHub project without a description yet.';

  const updated = new Date(repo.updated_at).toLocaleDateString(
    undefined,
    {month:'short', day:'numeric'}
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

      <p class="project-desc">${escapeHtml(description)}</p>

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

function renderRepositories(repos) {
  projects.splice(0, projects.length, ...repos);

  const markup = repos.map(projectCard).join('');

  $('#homeCards').innerHTML = repos.slice(0, 3)
    .map(projectCard)
    .join('');

  $('#allCards').innerHTML = markup ||
    '<div class="empty-state"><h3>No repositories found</h3><p>There are no repositories available for this account.</p></div>';

  $('#favCards').innerHTML =
    '<div class="empty-state"><h3>Favourites are coming next</h3><p>Your real GitHub repositories are connected. Favourite syncing is the next feature.</p></div>';

  $('#repoCount').textContent = String(repos.length).padStart(2, '0');
  $('#navProjectCount').textContent = repos.length;
  $('#resultCount').textContent = `${repos.length} repositories`;
  $('#favCount').textContent = '—';

  refreshIcons();
}

/* CONNECTION STATUS */

function setConnectionUI(connected, user) {
  currentUser = user || null;

  const label = $('#connectionLabel');
  const area = $('#connectionArea');
  const connect = $('#connectGithub');
  const disconnect = $('#disconnectGithub');
  const avatar = $('.top-avatar');
  const mini = $('.profile-mini');

  if (connected && user) {
    label.textContent = `Connected as @${user.login}`;
    area.classList.add('connected');

    connect.hidden = true;
    disconnect.hidden = false;

    if (avatar) {
      avatar.innerHTML = `
        <img
          src="${escapeHtml(user.avatar_url)}"
          alt=""
          style="width:100%;height:100%;object-fit:cover;border-radius:50%"
        >
      `;
    }

    if (mini) {
      mini.querySelector('b').textContent = user.name || user.login;
      mini.querySelector('span').textContent = `@${user.login}`;

      mini.querySelector('.avatar').innerHTML = `
        <img
          src="${escapeHtml(user.avatar_url)}"
          alt=""
          style="width:100%;height:100%;object-fit:cover;border-radius:50%"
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

    if (avatar) avatar.textContent = 'W';

    if (mini) {
      mini.querySelector('b').textContent = 'Welcome back';
      mini.querySelector('span').textContent = 'Your workspace';
      mini.querySelector('.avatar').textContent = 'W';
    }

    $('#apiResult').textContent =
      'Connect your GitHub account to load your repositories.';

    renderRepositories([]);
  }
}

/* SECURE GITHUB API CONNECTION */

async function github(path) {
  if (!window.ezgit?.githubRequest) {
    throw new Error(
      'GitHub integration is available in the EZGit desktop app. Please launch it with npm run desktop:dev.'
    );
  }

  return window.ezgit.githubRequest(path);
}

async function loadGithubData() {
  try {
    const repos = await github(
      '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member'
    );

    renderRepositories(repos);

    $('#apiResult').textContent =
      `Showing ${repos.length} repositories from your GitHub account.`;

    const recent = [];

    for (const repo of repos.slice(0, 3)) {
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

        <time>${new Date(item.updated).toLocaleDateString()}</time>
      </div>
    `).join('');

    refreshIcons();

  } catch (error) {
    $('#apiResult').textContent = error.message;
    showToast(error.message);
  }
}

async function refreshAuth() {
  try {
    const status = await window.ezgit.authStatus();

    setConnectionUI(status.connected, status.user);

    if (status.connected) {
      await loadGithubData();
    } else if (status.expired) {
      showToast('Your GitHub session expired. Please connect again.');
    }

  } catch (error) {
    setConnectionUI(false, null);
    showToast(error.message);
  }
}

/* GITHUB DEVICE SIGN-IN */

async function connectGithub() {
  const button = $('#connectGithub');

  button.disabled = true;
  button.textContent = 'Starting secure sign-in…';

  try {
    const session = await window.ezgit.startLogin();

    await window.ezgit.openExternal(session.verification_uri);

    $('#apiResult').innerHTML = `
      <div class="repo-data-row">
        <div class="repo-data-icon">
          <i data-lucide="shield-check"></i>
        </div>

        <div>
          <b>Finish signing in to GitHub</b>

          <small>
            Enter this one-time code on the GitHub page:
          </small>

          <h2 style="letter-spacing:4px;margin:10px 0">
            ${escapeHtml(session.user_code)}
          </h2>

          <small>
            EZGit is waiting for your approval.
            This code expires in ${Math.floor(session.expires_in / 60)} minutes.
          </small>
        </div>
      </div>
    `;

    refreshIcons();

    let interval = (session.interval || 5) * 1000;
    let elapsed = 0;

    if (loginTimer) clearInterval(loginTimer);

    loginTimer = setInterval(async () => {
      elapsed += interval;

      if (elapsed > session.expires_in * 1000) {
        clearInterval(loginTimer);
        loginTimer = null;

        button.disabled = false;
        button.innerHTML = '<i data-lucide="github"></i> Connect GitHub';

        refreshIcons();
        showToast('Sign-in code expired. Please try again.');
        return;
      }

      try {
        const result = await window.ezgit.pollLogin(session.device_code);

        if (result.status === 'complete') {
          clearInterval(loginTimer);
          loginTimer = null;

          button.disabled = false;

          await refreshAuth();

          showToast('GitHub connected successfully!');

        } else if (result.status === 'slow_down') {
          interval += 5000;

        } else if (
          result.status === 'expired' ||
          result.status === 'denied'
        ) {
          clearInterval(loginTimer);
          loginTimer = null;

          button.disabled = false;

          showToast(
            result.status === 'denied'
              ? 'GitHub sign-in was cancelled.'
              : 'Sign-in code expired. Please try again.'
          );

          refreshIcons();
        }

      } catch (error) {
        clearInterval(loginTimer);
        loginTimer = null;

        button.disabled = false;

        showToast(error.message);
        refreshIcons();
      }

    }, interval);

  } catch (error) {
    button.disabled = false;

    button.innerHTML =
      '<i data-lucide="github"></i> Connect GitHub';

    showToast(error.message);
    refreshIcons();
  }
}

$('#connectGithub').addEventListener('click', connectGithub);

$('#disconnectGithub').addEventListener('click', async () => {
  if (!confirm('Disconnect your GitHub account from EZGit?')) {
    return;
  }

  if (loginTimer) {
    clearInterval(loginTimer);
    loginTimer = null;
  }

  await window.ezgit.logout();

  setConnectionUI(false, null);

  showToast('GitHub disconnected. Your local EZGit data remains.');
});

/* REPOSITORY DETAILS */

function relativeDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toLocaleString();
}

async function openRepository(fullName) {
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

async function loadRepoTab(tab) {
  if (!activeRepo) return;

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

    if (tab === 'commits') {
      content.innerHTML = items.map(item => `
        <div class="repo-data-row">
          <div class="repo-data-icon">
            <i data-lucide="bookmark-check"></i>
          </div>

          <div>
            <b>${escapeHtml(item.commit.message.split('\n')[0])}</b>

            <small>
              ${escapeHtml(item.commit.author?.name || item.author?.login || 'Unknown author')}
              · ${relativeDate(item.commit.author?.date)}
            </small>

            <small>${escapeHtml(item.sha.slice(0, 7))}</small>
          </div>
        </div>
      `).join('') || '<p>No save points found.</p>';

    } else if (tab === 'branches') {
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

    $('#repoModalDescription').textContent = activeRepo.fullName;

    refreshIcons();

  } catch (error) {
    content.textContent = error.message;
  }
}

$$('[data-repo-tab]').forEach(button => {
  button.addEventListener('click', () => {
    loadRepoTab(button.dataset.repoTab);
  });
});

/* PAGE AND REPOSITORY CLICK EVENTS */

document.addEventListener('click', event => {
  const page = event.target.closest('[data-page]');

  if (page) {
    event.preventDefault();
    goToPage(page.dataset.page);
  }

  const repo = event.target.closest('[data-repo-fullname]');

  if (repo) {
    openRepository(repo.dataset.repoFullname);
  }

  if (
    event.target.closest('#closeRepoModal') ||
    event.target.id === 'repoModal'
  ) {
    $('#repoModal').classList.remove('open');
  }

  const link = event.target.closest('[data-open-github]');

  if (link) {
    event.preventDefault();
    window.ezgit.openExternal(link.href);
  }
});

/* SEARCH AND FILTERS */

$('#search').addEventListener('input', event => {
  const query = event.target.value.trim().toLowerCase();

  goToPage('projects');

  $$('#allCards .project-card').forEach(card => {
    card.hidden = !card.dataset.name.includes(query);
  });
});

$$('[data-filter]').forEach(button => {
  button.addEventListener('click', () => {
    $$('[data-filter]').forEach(item => {
      item.classList.toggle('selected', item === button);
    });

    const filter = button.dataset.filter;

    $$('#allCards .project-card').forEach(card => {
      card.hidden =
        filter !== 'all' && card.dataset.language !== filter;
    });
  });
});

$('#addProject')?.addEventListener('click', () => {
  showToast('Connect GitHub to add and view real projects.');
});

$('#addBranch')?.addEventListener('click', () => {
  showToast(
    'Branch creation will be added after the read-only GitHub connection.'
  );
});

/* LEARNING CENTRE */

function openLesson(original) {
  const lesson = lessons.find(item => item.original === original);

  if (!lesson) return;

  $('#modalName').textContent = lesson.name;

  $('#modalOriginal').textContent =
    `GitHub calls this: ${lesson.original}`;

  $('#modalDesc').textContent = lesson.description;
  $('#modalExample').textContent = lesson.example;

  $('#modalIcon').innerHTML = `
    <i data-lucide="${lesson.icon}"></i>
  `;

  $('#modal').classList.add('open');

  refreshIcons();
}

document.addEventListener('click', event => {
  const lesson = event.target.closest('[data-lesson]');

  if (lesson) {
    openLesson(lesson.dataset.lesson);
  }

  const toast = event.target.closest('[data-toast]');

  if (toast) {
    showToast(toast.dataset.toast);
  }

  if (
    event.target.closest('#closeModal, #gotIt') ||
    event.target.id === 'modal'
  ) {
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

    <small>GitHub: ${escapeHtml(lesson.original)}</small>

    <p>${escapeHtml(lesson.description)}</p>
  </button>
`).join('');

/* EMPTY STATES BEFORE SIGN-IN */

function renderEmptyState() {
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

/* START EZGIT */

renderEmptyState();
refreshIcons();

if (window.ezgit) {
  refreshAuth();
} else {
  setConnectionUI(false, null);
}
