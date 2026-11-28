
const projects = [
  {name:'Portfolio Website',description:'A home for the work you are proud of.',language:'React',cover:'cover-1',icon:'panels-top-left',updated:'2 hours ago',favourite:true},
  {name:'Bubble Bliss',description:'A sweet little bubble tea menu.',language:'JavaScript',cover:'cover-2',icon:'cup-soda',updated:'Yesterday',favourite:true},
  {name:'EZGit',description:'GitHub, made a little easier.',language:'JavaScript',cover:'cover-3',icon:'git-branch',updated:'Today',favourite:true},
  {name:'Study Planner',description:'A calmer way to plan your study time.',language:'CSS',cover:'cover-4',icon:'calendar-check',updated:'3 days ago',favourite:false},
  {name:'Weather Cards',description:'A colourful look at the weather.',language:'JavaScript',cover:'cover-5',icon:'cloud-sun',updated:'Last week',favourite:false},
  {name:'Travel Journal',description:'Little memories from places you visit.',language:'React',cover:'cover-6',icon:'map-pinned',updated:'Last week',favourite:true}
];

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

const activities = [
  {icon:'bookmark-check',title:'Saved a new version',detail:'EZGit · First dashboard layout',time:'2 hours ago'},
  {icon:'git-branch',title:'Started an experiment',detail:'Portfolio Website · New navigation',time:'Yesterday'},
  {icon:'file-plus-2',title:'Added some project files',detail:'Bubble Bliss · 4 files',time:'Yesterday'},
  {icon:'git-merge',title:'Brought changes together',detail:'Study Planner · Main version',time:'2 days ago'}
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

function refreshIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function projectCard(project) {
  return `
    <article class="project-card" data-name="${project.name.toLowerCase()}" data-language="${project.language}">
      <div class="project-cover ${project.cover}">
        <div class="cover-art">
          <i data-lucide="${project.icon}"></i>
        </div>

        <button class="project-fav ${project.favourite ? 'on' : ''}"
          data-favourite="${project.name}" aria-label="Toggle favourite">
          <i data-lucide="heart"></i>
        </button>
      </div>

      <div class="project-meta">
        <h3>${project.name}</h3>
        <span class="language-tag">${project.language}</span>
      </div>

      <p class="project-desc">${project.description}</p>

      <div class="project-foot">
        <span><i data-lucide="clock-3"></i> ${project.updated}</span>
        <span><i data-lucide="folder"></i> Project Box</span>
      </div>
    </article>
  `;
}

function renderProjects() {
  $('#homeCards').innerHTML = projects.slice(0, 3).map(projectCard).join('');
  $('#allCards').innerHTML = projects.map(projectCard).join('');

  $('#favCards').innerHTML = projects
    .filter(project => project.favourite)
    .map(projectCard)
    .join('');

  $('#repoCount').textContent = String(projects.length).padStart(2, '0');

  $('#favCount').textContent = String(
    projects.filter(project => project.favourite).length
  ).padStart(2, '0');

  $('#navProjectCount').textContent = projects.length;
  $('#resultCount').textContent = `${projects.length} projects`;

  $('#emptyFavourites').hidden = projects.some(
    project => project.favourite
  );

  refreshIcons();
}

function renderActivity() {
  $('#timeline').innerHTML = activities.slice(0, 3).map(item => `
    <div class="activity-item">
      <div class="activity-symbol">
        <i data-lucide="${item.icon}"></i>
      </div>
      <div class="activity-copy">
        <b>${item.title}</b>
        <span>${item.detail}</span>
      </div>
      <time class="activity-time">${item.time}</time>
    </div>
  `).join('');

  $('#allTimeline').innerHTML = activities.map(item => `
    <div class="history-item">
      <div class="history-icon">
        <i data-lucide="${item.icon}"></i>
      </div>
      <div class="history-copy">
        <b>${item.title}</b>
        <p>${item.detail}</p>
      </div>
      <time>${item.time}</time>
    </div>
  `).join('');

  refreshIcons();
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

  if (id === 'favourites') {
    renderProjects();
  }

  window.scrollTo({top:0, behavior:'smooth'});
}

function showToast(message) {
  const toast = $('#toast');

  toast.textContent = message;
  toast.classList.add('show');

  window.setTimeout(() => {
    toast.classList.remove('show');
  }, 2200);
}

function openLesson(original) {
  const lesson = lessons.find(item => item.original === original);

  if (!lesson) return;

  $('#modalName').textContent = lesson.name;
  $('#modalOriginal').textContent = `GitHub calls this: ${lesson.original}`;
  $('#modalDesc').textContent = lesson.description;
  $('#modalExample').textContent = lesson.example;

  $('#modalIcon').innerHTML = `
    <i data-lucide="${lesson.icon}"></i>
  `;

  $('#modal').classList.add('open');

  refreshIcons();
}

document.addEventListener('click', event => {
  const pageButton = event.target.closest('[data-page]');

  if (pageButton) {
    event.preventDefault();
    goToPage(pageButton.dataset.page);
  }

  const favouriteButton = event.target.closest('[data-favourite]');

  if (favouriteButton) {
    const project = projects.find(
      item => item.name === favouriteButton.dataset.favourite
    );

    if (project) {
      project.favourite = !project.favourite;
      renderProjects();

      showToast(
        project.favourite
          ? 'Added to favourites'
          : 'Removed from favourites'
      );
    }
  }

  const lessonButton = event.target.closest('[data-lesson]');

  if (lessonButton) {
    openLesson(lessonButton.dataset.lesson);
  }

  const toastButton = event.target.closest('[data-toast]');

  if (toastButton) {
    showToast(toastButton.dataset.toast);
  }

  if (event.target.closest('#closeModal, #gotIt')) {
    $('#modal').classList.remove('open');
  }

  if (event.target.id === 'modal') {
    $('#modal').classList.remove('open');
  }
});

$$('[data-filter]').forEach(button => {
  button.addEventListener('click', () => {
    $$('[data-filter]').forEach(item => {
      item.classList.toggle('selected', item === button);
    });

    const filter = button.dataset.filter;

    $$('#allCards .project-card').forEach(card => {
      card.hidden = filter !== 'all' && card.dataset.language !== filter;
    });
  });
});

$('#search').addEventListener('input', event => {
  const query = event.target.value.trim().toLowerCase();

  goToPage('projects');

  $$('#allCards .project-card').forEach(card => {
    card.hidden = !card.dataset.name.includes(query);
  });
});

$('#addProject').addEventListener('click', () => {
  if (projects.some(project => project.name === 'A New Idea')) {
    return showToast('Your sample project is already here.');
  }

  projects.unshift({
    name:'A New Idea',
    description:'A fresh little space for something new.',
    language:'JavaScript',
    cover:'cover-1',
    icon:'lightbulb',
    updated:'Just added',
    favourite:false
  });

  renderProjects();
  showToast('Your new sample project is ready.');
});

$('#addBranch').addEventListener('click', () => {
  showToast('Your sample Experiment Version is ready to explore.');
});

/* Theme controls */

function setTheme(dark) {
  document.body.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';

  $('#theme').innerHTML = `
    <i data-lucide="${dark ? 'sun' : 'moon'}"></i>
  `;

  $('#theme').setAttribute(
    'aria-label',
    dark ? 'Switch to light mode' : 'Switch to dark mode'
  );

  $('#lightMode').classList.toggle('selected', !dark);
  $('#darkMode').classList.toggle('selected', dark);

  try {
    localStorage.setItem('ezgit-theme', dark ? 'dark' : 'light');
  } catch (error) {
    // Theme still works for this session if storage is unavailable.
  }

  refreshIcons();
}

$('#theme').addEventListener('click', () => {
  setTheme(!document.body.classList.contains('dark'));
});

$('#lightMode').addEventListener('click', () => {
  setTheme(false);
});

$('#darkMode').addEventListener('click', () => {
  setTheme(true);
});

/* Dark mode is the default */

let savedTheme = 'dark';

try {
  savedTheme = localStorage.getItem('ezgit-theme') || 'dark';
} catch (error) {
  savedTheme = 'dark';
}

setTheme(savedTheme !== 'light');

/* GitHub username search */

$('#userForm').addEventListener('submit', async event => {
  event.preventDefault();

  const username = $('#username').value.trim();
  const result = $('#apiResult');

  result.textContent = 'Looking for that profile…';

  try {
    const response = await fetch(
      `https://api.github.com/users/${encodeURIComponent(username)}`
    );

    if (!response.ok) {
      throw new Error(
        response.status === 404
          ? 'We could not find that username.'
          : 'GitHub is unavailable right now. Try again in a moment.'
      );
    }

    const user = await response.json();

    result.innerHTML = `
      <div class="api-user">
        <img src="${user.avatar_url}" alt="">

        <div>
          <b>${user.name || user.login}</b>
          <br>
          <small>
            @${user.login} · ${user.public_repos} public projects · ${user.followers} followers
          </small>
          <br>
          <a href="${user.html_url}" target="_blank" rel="noopener">
            View GitHub profile ↗
          </a>
        </div>
      </div>
    `;
  } catch (error) {
    result.textContent = error.message;
  }
});

/* Learning cards */

$('#learnCards').innerHTML = lessons.map(lesson => `
  <button class="learn-card" data-lesson="${lesson.original}">
    <span class="learn-card-icon">
      <i data-lucide="${lesson.icon}"></i>
    </span>

    <b>${lesson.name}</b>
    <small>GitHub: ${lesson.original}</small>
    <p>${lesson.description}</p>
  </button>
`).join('');

/* Initial display */

renderProjects();
renderActivity();
refreshIcons();
