/* ═══════════════════════════════════════════════════════════
   Поляна — клиентский JS (v0.2.0)
   ═══════════════════════════════════════════════════════════ */

function openUserProfile(id) {
  window._openUserProfile && window._openUserProfile(id);
}

(function () {
  'use strict';

  var API = '/api';
  var CU = null;   // текущий пользователь
  var TOKEN = null; // JWT-токен

  var $ = function (i) { return document.getElementById(i); };

  // ═══════ DOM-элементы ═══════
  var $as = $('auth-screen'), $ms = $('main-screen'), $he = $('header-email');
  var $vf = $('view-feed'), $vp = $('view-profile'), $vs = $('view-settings'), $vu = $('view-user');
  var $nf = $('nav-feed'), $np = $('nav-profile'), $ns = $('nav-settings');
  var NB = [$nf, $np, $ns], VS = [$vf, $vp, $vs];
  var $feed = $('feed'), $fh = $('feed-header'), $pt = $('post-text'), $pf = $('post-file'), $fl = $('file-label'), $pm = $('post-msg');

  // ═══════ Утилиты для JWT-запросов ═══════

  function authHeaders(extra) {
    var h = {};
    if (TOKEN) h['Authorization'] = 'Bearer ' + TOKEN;
    if (extra) {
      for (var k in extra) h[k] = extra[k];
    }
    return h;
  }

  function jsonAuthHeaders() {
    return authHeaders({ 'Content-Type': 'application/json' });
  }

  // ═══════ Мат-фильтр (клиентский, запасной слой) ═══════

  var MAT_ROOTS = [
    'хуй','хуя','хуе','хуи','хуё','хую','хуйн','хуек',
    'пизд','пиздь','пиздец','пизда','пиздюл',
    'ебл','еба','ебу','ебёт','ебаш','ебан','ебач','ебись','ебнут',
    'бля','блят','бляд','бляц','бляч','блять','бляха',
    'сука','суки','сукен','сучк','сучий',
    'пидор','пидорас','пидорок','пидр','пидрил',
    'ганд','гандон','гандин',
    'мудак','мудач','мудил','мудень',
    'дерьмо','дермо','дрисня','дрюч',
    'жопа','жопу','жопе','жопой','жопищ',
    'шлюх','шлюш','шлюха','шлюшка',
    'нах','наху','нахе','нахи','нахер',
    'говн','говно','говна','говнищ',
    'чмо','чмок','чмыр','чмош',
    'выблядок','выблядк',
    'дроч','дрочь','дрочк',
    'дебил','дебилк','дебилищ',
    'кретин','кретинк',
    'придурок','придурк',
    'манда','мандав','мандить',
    'ебал','ебаль','ебло','ебли',
    'заеб','заеби','заеба',
    'уеби','уеба','уебы',
    'обоср','обосс','заср','наср','выср','поср',
    'выперд','бздун','бздюх','пердун'
  ];

  function censor(t) {
    if (!t) return '';
    var safe = esc(t);
    // Восстанавливаем теги spoiler-mat, созданные сервером
    safe = safe.replace(/&lt;span class="spoiler-mat"&gt;(.*?)&lt;\/span&gt;/g, '<span class="spoiler-mat">$1</span>');
    // Запасной фильтр для клиентской части
    for (var i = 0; i < MAT_ROOTS.length; i++) {
      safe = safe.replace(new RegExp(MAT_ROOTS[i] + '[а-яА-ЯёЁ]*', 'gi'), function (m) {
        if (m.indexOf('spoiler-mat') !== -1) return m;
        return '<span class="spoiler-mat">' + m + '</span>';
      });
    }
    return safe;
  }

  function esc(s) {
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  function fmtDate(s) {
    if (!s) return '';
    try {
      var d = new Date(s + 'Z');
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }) +
        ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    } catch (_) { return s; }
  }

  function av(url, name, sz) {
    var c = sz === 'sm' ? 'avatar-sm' : sz === 'lg' ? 'avatar-lg' : 'avatar';
    if (url) return '<img class="' + c + '" src="' + esc(url) + '" alt="">';
    return '<div class="avatar-ph ' + c + '">' + (name || '?')[0].toUpperCase() + '</div>';
  }

  // ═══════ Авторизация ═══════

  document.querySelectorAll('.auth-tab').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('.auth-tab').forEach(function (x) { x.classList.remove('active'); });
      t.classList.add('active');
      $('form-login').style.display = t.dataset.tab === 'login' ? 'flex' : 'none';
      $('form-register').style.display = t.dataset.tab === 'register' ? 'flex' : 'none';
      $('login-error').textContent = '';
      $('reg-error').textContent = '';
    });
  });

  $('form-login').addEventListener('submit', async function (e) {
    e.preventDefault();
    var er = $('login-error');
    er.textContent = '';
    try {
      var r = await fetch(API + '/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('login-email').value.trim(), password: $('login-pass').value })
      });
      var d = await r.json();
      if (!r.ok) { er.textContent = d.error; return; }
      CU = d.user;
      TOKEN = d.token;
      saveU();
      showM();
    } catch (_) { er.textContent = 'Сеть недоступна'; }
  });

  $('form-register').addEventListener('submit', async function (e) {
    e.preventDefault();
    var er = $('reg-error');
    er.textContent = '';
    try {
      var r = await fetch(API + '/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('reg-email').value.trim(), password: $('reg-pass').value })
      });
      var d = await r.json();
      if (!r.ok) { er.textContent = d.error; return; }
      CU = d.user;
      TOKEN = d.token;
      saveU();
      showM();
    } catch (_) { er.textContent = 'Сеть недоступна'; }
  });

  function doLogout() {
    CU = null;
    TOKEN = null;
    localStorage.clear();
    $ms.style.display = 'none';
    $as.style.display = 'flex';
  }

  $('btn-logout-settings').addEventListener('click', doLogout);

  // ═══════ Навигация ═══════

  function hideAll() {
    $vf.style.display = 'none';
    $vp.style.display = 'none';
    $vu.style.display = 'none';
    $vs.style.display = 'none';
  }

  function sw(i) {
    NB.forEach(function (b, x) { b.classList.toggle('active', x === i); });
    hideAll();
    VS[i].style.display = '';
    if (i === 0) loadFeed();
    if (i === 1) loadProfile();
    if (i === 2) loadSettings();
  }

  $nf.addEventListener('click', function () { sw(0); });
  $np.addEventListener('click', function () { sw(1); });
  $ns.addEventListener('click', function () { sw(2); });
  $('btn-logo').addEventListener('click', function (e) { e.preventDefault(); sw(0); });

  document.addEventListener('click', function (e) {
    if (!e.target.closest('.notif-panel') && !e.target.closest('#btn-notif'))
      $('notif-panel').classList.remove('open');
    document.querySelectorAll('.dropdown.open').forEach(function (d) {
      if (!d.contains(e.target)) d.classList.remove('open');
    });
  });

  // ═══════ Уведомления ═══════

  $('btn-notif').addEventListener('click', async function (e) {
    e.stopPropagation();
    var p = $('notif-panel');
    p.classList.toggle('open');
    if (p.classList.contains('open')) {
      await loadNotifs();
      await fetch(API + '/notifications/read', {
        method: 'POST',
        headers: jsonAuthHeaders(),
        body: JSON.stringify({})
      });
      setTimeout(function () { $('notif-count').textContent = '0'; }, 500);
    }
  });

  async function loadNotifs() {
    var el = $('notif-list');
    el.innerHTML = '<div class="notif-empty"><span class="spinner"></span></div>';
    try {
      var r = await fetch(API + '/notifications/' + CU.id, {
        headers: authHeaders()
      });
      var d = await r.json();
      var ns = d.notifications || [];
      if (!ns.length) { el.innerHTML = '<div class="notif-empty">Нет уведомлений</div>'; return; }
      el.innerHTML = '';
      ns.forEach(function (n) {
        var item = document.createElement('div');
        item.className = 'notif-item' + (n.is_read ? '' : ' unread');
        var actions = '';
        if (n.type === 'friend_request') {
          actions = '<div class="notif-actions">' +
            '<button class="notif-btn notif-btn-accept" data-action="accept" data-uid="' + n.from_user_id + '">Принять</button>' +
            '<button class="notif-btn notif-btn-reject" data-action="reject" data-uid="' + n.from_user_id + '">Отклонить</button></div>';
        }
        item.innerHTML = '<div class="notif-text">' + esc(n.text) +
          '<div class="notif-time">' + fmtDate(n.created_at) + '</div>' + actions + '</div>';
        el.appendChild(item);
      });
      el.querySelectorAll('[data-action]').forEach(function (b) {
        b.addEventListener('click', async function () {
          var uid = this.dataset.uid;
          var act = this.dataset.action;
          var url = act === 'accept' ? API + '/friends/accept' : API + '/friends/reject';
          await fetch(url, {
            method: 'POST',
            headers: jsonAuthHeaders(),
            body: JSON.stringify({ friend_id: Number(uid) })
          });
          loadNotifs();
        });
      });
    } catch (_) { el.innerHTML = '<div class="notif-empty">Ошибка</div>'; }
  }

  function updateNotifBadge() {
    if (!CU || !TOKEN) return;
    fetch(API + '/notifications/' + CU.id, { headers: authHeaders() })
      .then(function (r) { return r.json(); })
      .then(function (d) { $('notif-count').textContent = d.unread || 0; })
      .catch(function () { });
  }

  setInterval(updateNotifBadge, 15000);

  // ═══════ Посты ═══════

  function makePostEl(post) {
    var el = document.createElement('div');
    el.className = 'post-card';
    el.dataset.postId = post.id;

    var nick = post.user_nickname || '';
    var clickableAvatar = '<a href="#" onclick="openUserProfile(' + post.user_id + ');return false" style="text-decoration:none">' +
      av(post.user_avatar_url, post.user_email) + '</a>';

    var authDisp = nick
      ? '<a href="#" class="post-nick" onclick="openUserProfile(' + post.user_id + ');return false" style="text-decoration:none;color:#4a7a3e;font-weight:bold">' + esc(nick) + '</a> <span class="post-email">' + esc(post.user_email) + '</span>'
      : '<a href="#" class="post-nick" onclick="openUserProfile(' + post.user_id + ');return false" style="text-decoration:none;color:#4a7a3e;font-weight:bold">' + esc(post.user_email) + '</a>';

    var media = '';
    if (post.media_type === 'image' && post.media_url) {
      media = '<div class="post-media"><img src="' + esc(post.media_url) + '" loading="lazy"></div>';
    } else if (post.media_type === 'video' && post.media_url) {
      media = '<div class="post-media"><video controls preload="metadata"><source src="' + esc(post.media_url) + '"></video></div>';
    }

    var txt = post.text
      ? '<div class="post-text" data-original="' + esc(post.text) + '">' + censor(esc(post.text)) + '</div>'
      : '<div class="post-text"></div>';

    var comments = post.comments || [];
    var cHtml = '';
    comments.forEach(function (c) { cHtml += makeCommentHtml(c); });

    var isOwn = CU && post.user_id === CU.id;
    var dots = isOwn
      ? '<div class="dots-wrap"><button class="btn-dots" title="Ещё">⋮</button><div class="dropdown"><button data-a="edit-post">Редактировать</button><button class="danger" data-a="delete-post">Удалить</button></div></div>'
      : '';

    el.innerHTML = '<div class="post-head">' + clickableAvatar +
      '<div class="post-info"><div>' + authDisp + '</div>' +
      '<div class="post-date">' + fmtDate(post.created_at) + '</div></div>' + dots + '</div>' +
      txt + media +
      '<div class="post-actions"><button class="btn-toggle-comments">💬 ' + comments.length + '</button></div>' +
      '<div class="comments-block" id="comments-' + post.id + '">' +
      '<div class="comments-list">' + cHtml + '</div>' +
      '<div class="comment-form"><input class="comment-input" placeholder="Комментарий..." maxlength="500">' +
      '<button class="btn-send-comment">➤</button></div></div>';

    if (isOwn) {
      var dd = el.querySelector('.dropdown');
      el.querySelector('.btn-dots').addEventListener('click', function (e) {
        e.stopPropagation();
        dd.classList.toggle('open');
      });
      el.querySelector('[data-a="delete-post"]').addEventListener('click', async function () {
        if (!confirm('Удалить?')) return;
        var r = await fetch(API + '/posts/' + post.id, {
          method: 'DELETE',
          headers: jsonAuthHeaders()
        });
        if (r.ok) loadFeed();
      });
      el.querySelector('[data-a="edit-post"]').addEventListener('click', function () {
        startEditPost(el, post);
      });
    }

    el.querySelector('.btn-toggle-comments').addEventListener('click', function () {
      el.querySelector('.comments-block').classList.toggle('open');
    });

    var ci = el.querySelector('.comment-input'), sb = el.querySelector('.btn-send-comment');

    async function sendC() {
      var t = ci.value.trim();
      if (!t) return;
      sb.disabled = true;
      try {
        var r = await fetch(API + '/comments/create', {
          method: 'POST',
          headers: jsonAuthHeaders(),
          body: JSON.stringify({ post_id: post.id, text: t })
        });
        var d = await r.json();
        if (r.ok && d.comment) {
          el.querySelector('.comments-list').insertAdjacentHTML('beforeend', makeCommentHtml(d.comment));
          ci.value = '';
          var c2 = el.querySelector('.btn-toggle-comments');
          c2.textContent = '💬 ' + ((parseInt(c2.textContent.replace('💬 ', '')) || 0) + 1);
          initCommentDots(el);
        }
      } catch (_) { }
      sb.disabled = false;
    }

    sb.addEventListener('click', sendC);
    ci.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendC(); }
    });

    initCommentDots(el);
    return el;
  }

  function makeCommentHtml(c) {
    var isOwn = CU && c.user_id === CU.id;
    var dots = isOwn
      ? '<div class="comment-dots dots-wrap"><button class="btn-dots" title="Ещё">⋮</button><div class="dropdown"><button data-a="edit-comment" data-cid="' + c.id + '">Редактировать</button><button class="danger" data-a="delete-comment" data-cid="' + c.id + '">Удалить</button></div></div>'
      : '';
    return '<div class="comment-item" data-comment-id="' + c.id + '">' +
      '<a href="#" onclick="openUserProfile(' + c.user_id + ');return false" style="text-decoration:none">' + av(c.user_avatar_url, c.user_email, 'sm') + '</a>' +
      '<div class="comment-body"><div class="comment-header">' +
      '<a href="#" class="comment-nick" onclick="openUserProfile(' + c.user_id + ');return false" style="text-decoration:none;color:#4a7a3e">' + esc(c.user_nickname || c.user_email) + '</a>' +
      '<span class="comment-date">' + fmtDate(c.created_at) + '</span></div>' +
      '<div class="comment-text" data-original="' + esc(c.text) + '">' + censor(esc(c.text)) + '</div></div>' + dots + '</div>';
  }

  function initCommentDots(container) {
    container.querySelectorAll('.comment-dots .btn-dots').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var dd = this.nextElementSibling;
        document.querySelectorAll('.dropdown.open').forEach(function (d) {
          if (d !== dd) d.classList.remove('open');
        });
        dd.classList.toggle('open');
      });
    });
    container.querySelectorAll('[data-a="delete-comment"]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var cid = this.dataset.cid;
        if (!confirm('Удалить?')) return;
        var r = await fetch(API + '/comments/' + cid, {
          method: 'DELETE',
          headers: jsonAuthHeaders()
        });
        if (r.ok) {
          var item = container.querySelector('[data-comment-id="' + cid + '"]');
          if (item) {
            item.remove();
            var pc = container.closest('.post-card');
            if (pc) {
              var cb = pc.querySelector('.btn-toggle-comments');
              cb.textContent = '💬 ' + ((parseInt(cb.textContent.replace('💬 ', '')) || 0) - 1);
            }
          }
        }
      });
    });
    container.querySelectorAll('[data-a="edit-comment"]').forEach(function (b) {
      b.addEventListener('click', function () {
        var cid = this.dataset.cid;
        var item = container.querySelector('[data-comment-id="' + cid + '"]');
        if (item) startEditComment(item, cid);
      });
    });
  }

  function startEditPost(card, post) {
    var txtEl = card.querySelector('.post-text');
    var orig = txtEl.dataset.original || '';
    var box = document.createElement('div');
    box.className = 'edit-box';
    box.innerHTML = '<textarea>' + esc(orig) + '</textarea><div class="edit-actions"><button class="btn-save-edit">Сохранить</button><button class="btn-cancel-edit">Отмена</button></div>';
    txtEl.style.display = 'none';
    txtEl.parentNode.insertBefore(box, txtEl);
    box.querySelector('.btn-cancel-edit').addEventListener('click', function () {
      box.remove();
      txtEl.style.display = '';
    });
    box.querySelector('.btn-save-edit').addEventListener('click', async function () {
      var nt = box.querySelector('textarea').value.trim();
      if (!nt) { box.remove(); txtEl.style.display = ''; return; }
      var r = await fetch(API + '/posts/' + post.id, {
        method: 'PATCH',
        headers: jsonAuthHeaders(),
        body: JSON.stringify({ text: nt })
      });
      if (r.ok) {
        var d = await r.json();
        var newText = d.post ? d.post.text : nt;
        txtEl.dataset.original = newText;
        txtEl.innerHTML = censor(esc(newText));
        txtEl.style.display = '';
        box.remove();
      }
    });
  }

  function startEditComment(item, cid) {
    var txtEl = item.querySelector('.comment-text');
    var orig = txtEl.dataset.original || '';
    var box = document.createElement('div');
    box.className = 'edit-box';
    box.innerHTML = '<textarea>' + esc(orig) + '</textarea><div class="edit-actions"><button class="btn-save-edit">Сохранить</button><button class="btn-cancel-edit">Отмена</button></div>';
    txtEl.style.display = 'none';
    txtEl.parentNode.insertBefore(box, txtEl);
    box.querySelector('.btn-cancel-edit').addEventListener('click', function () {
      box.remove();
      txtEl.style.display = '';
    });
    box.querySelector('.btn-save-edit').addEventListener('click', async function () {
      var nt = box.querySelector('textarea').value.trim();
      if (!nt) return;
      var r = await fetch(API + '/comments/' + cid, {
        method: 'PATCH',
        headers: jsonAuthHeaders(),
        body: JSON.stringify({ text: nt })
      });
      if (r.ok) {
        var d = await r.json();
        var newText = d.comment ? d.comment.text : nt;
        txtEl.dataset.original = newText;
        txtEl.innerHTML = censor(esc(newText));
        txtEl.style.display = '';
        box.remove();
      }
    });
  }

  // ═══════ Лента ═══════

  async function loadFeed() {
    $feed.innerHTML = '';
    $fh.innerHTML = '<span class="spinner"></span> Загружаем ленту...';
    try {
      var r = await fetch(API + '/posts/feed');
      var d = await r.json();
      var ps = d.posts || [];
      if (!ps.length) {
        $fh.textContent = 'Лента пуста';
        $feed.innerHTML = '<div class="empty-feed">Пока нет постов.<br>Будьте первым!</div>';
        return;
      }
      $fh.textContent = 'Лента · ' + ps.length + ' постов';
      ps.forEach(function (p) { $feed.appendChild(makePostEl(p)); });
    } catch (_) { $fh.textContent = 'Ошибка загрузки'; }
  }

  // ═══════ Тёма (Светлая / Ночная Поляна) ═══════

  function applyTheme(isDark) {
    if (isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('theme', 'light');
    }
  }

  if (localStorage.getItem('theme') === 'dark') {
    applyTheme(true);
  }

  var $td = $('theme-dark');
  if ($td) {
    $td.addEventListener('change', function () {
      applyTheme(this.checked);
    });
  }

  // ═══════ Профиль (свой) ═══════

  async function loadProfile() {
    var pf = $('profile-feed'), ph = $('profile-header');
    pf.innerHTML = '';
    ph.innerHTML = '<span class="spinner"></span>...';
    try {
      var r = await fetch(API + '/users/' + CU.id, { headers: authHeaders() });
      var d = await r.json();
      var u = d.user;
      var posts = d.posts || [];

      var nick = u.nickname || '';
      var statusHtml = u.status_text ? '<div class="user-status-badge">' + esc(u.status_text) + '</div>' : '';
      $('profile-header-content').innerHTML = av(u.avatar_url, u.email, 'lg') +
        '<div><div class="profile-email">' + (nick ? esc(nick) : esc(u.email)) + '</div>' +
        (nick ? '<div class="post-email">' + esc(u.email) + '</div>' : '') +
        statusHtml +
        '<div class="profile-date">На Поляне с ' + fmtDate(u.created_at) + ' · ' +
        (u.is_online ? '<span class="online-text">● В сети</span>' : '') +
        '</div></div>';

      $('profile-posts-count').textContent = posts.length;

      if (!posts.length) {
        ph.textContent = 'Мои публикации';
        pf.innerHTML = '<div class="empty-feed">Вы ещё не написали ни одного поста.</div>';
        return;
      }
      ph.textContent = 'Мои публикации · ' + posts.length;
      posts.forEach(function (p) { pf.appendChild(makePostEl(p)); });
    } catch (_) { ph.textContent = 'Ошибка'; }
  }

  // ═══════ Профиль (чужой) ═══════

  window._openUserProfile = async function (userId) {
    if (CU && userId === CU.id) { sw(1); return; }
    hideAll();
    $vu.style.display = '';
    $('user-header-content').innerHTML = '<span class="spinner"></span>';
    $('user-feed').innerHTML = '';
    try {
      var r = await fetch(API + '/users/' + userId, { headers: authHeaders() });
      var d = await r.json();
      if (!r.ok) { $('user-header-content').textContent = d.error; return; }
      var u = d.user;
      var posts = d.posts || [];
      var nick = u.nickname || '';
      var isOwnProfile = CU && u.id === CU.id;

      var onlineHtml = u.is_online
        ? '<span class="online-badge"></span> <span class="online-text">В сети</span>'
        : '<span class="offline-text">Не в сети</span>';

      var statusHtml = u.status_text ? '<div class="user-status-badge">' + esc(u.status_text) + '</div>' : '';

      var friendBtn = '';
      if (!isOwnProfile && CU) {
        var fr = await fetch(API + '/friends/status?friend_id=' + u.id, { headers: authHeaders() });
        var fd = await fr.json();
        if (!fd.status) {
          friendBtn = '<button class="btn-friend-profile" data-action="request" data-uid="' + u.id + '">🤝 Подружиться</button>';
        } else if (fd.status === 'pending') {
          friendBtn = '<button class="btn-friend-profile pending" data-action="cancel" data-uid="' + u.id + '">Заявка отправлена</button>';
        } else {
          friendBtn = '<button class="btn-friend-profile friends" data-action="remove" data-uid="' + u.id + '">Вы друзья 🤝</button>';
        }
      }

      $('user-header-content').innerHTML = av(u.avatar_url, u.email, 'lg') +
        '<div><div class="profile-email">' +
        (nick ? esc(nick) : esc(u.email)) +
        '</div>' +
        (nick ? '<div class="post-email">' + esc(u.email) + '</div>' : '') +
        statusHtml +
        '<div class="profile-date">На Поляне с ' + fmtDate(u.created_at) + ' · ' + onlineHtml + '</div>' +
        friendBtn +
        '</div>';

      $('user-posts-count').textContent = posts.length;
      $('user-header').textContent = 'Публикации · ' + posts.length;

      if (d.is_private_hidden) {
        $('user-feed').innerHTML = '<div class="empty-feed">🔒 Профиль скрыт</div>';
      } else if (!posts.length) {
        $('user-feed').innerHTML = '<div class="empty-feed">Пока нет постов.</div>';
      } else {
        posts.forEach(function (p) { $('user-feed').appendChild(makePostEl(p)); });
      }

      $('user-header-content').querySelectorAll('.btn-friend-profile').forEach(function (b) {
        b.addEventListener('click', async function () {
          var act = this.dataset.action;
          var uid = Number(this.dataset.uid);
          if (act === 'request') {
            await fetch(API + '/friends/request', {
              method: 'POST',
              headers: jsonAuthHeaders(),
              body: JSON.stringify({ friend_id: uid })
            });
            openUserProfile(uid);
          } else if (act === 'remove') {
            if (!confirm('Удалить из друзей?')) return;
            await fetch(API + '/friends/remove', {
              method: 'POST',
              headers: jsonAuthHeaders(),
              body: JSON.stringify({ friend_id: uid })
            });
            openUserProfile(uid);
          }
        });
      });
    } catch (_) { $('user-header-content').textContent = 'Ошибка'; }
  };

  // ═══════ Настройки ═══════

  function loadSettings() {
    $('profile-nick').value = CU.nickname || '';
    $('profile-status').value = CU.status_text || '';
    $('avatar-preview-wrap').innerHTML = av(CU.avatar_url, CU.email, 'lg');
    $('profile-avatar-file').value = '';
    if ($('avatar-file-label')) $('avatar-file-label').textContent = '';
    $('privacy-guests').checked = CU.is_private === 1;
    $('theme-dark').checked = localStorage.getItem('theme') === 'dark';
  }

  var $paf = $('profile-avatar-file');
  if ($paf) {
    $paf.addEventListener('change', function () {
      var lbl = $('avatar-file-label');
      if (lbl) lbl.textContent = this.files[0] ? this.files[0].name : '';
    });
  }

  $('form-profile').addEventListener('submit', async function (e) {
    e.preventDefault();
    var msg = $('profile-msg');
    msg.className = 'pwd-msg';
    msg.innerHTML = '<span class="spinner"></span>...';
    var fd = new FormData();
    fd.append('nickname', $('profile-nick').value.trim());
    fd.append('status_text', $('profile-status').value.trim());
    var f = $('profile-avatar-file').files[0];
    if (f) fd.append('avatar', f);
    try {
      var r = await fetch(API + '/profile/update', { method: 'POST', headers: authHeaders(), body: fd });
      var d = await r.json();
      if (!r.ok) { msg.className = 'pwd-msg err'; msg.textContent = d.error; return; }
      CU = d.user;
      saveU();
      msg.className = 'pwd-msg ok';
      msg.textContent = 'Обновлено!';
      $he.textContent = CU.nickname || CU.email;
      loadSettings();
      setTimeout(function () { msg.textContent = ''; }, 3000);
    } catch (_) { msg.className = 'pwd-msg err'; msg.textContent = 'Ошибка'; }
  });

  $('form-pwd').addEventListener('submit', async function (e) {
    e.preventDefault();
    var msg = $('pwd-msg');
    var o = $('pwd-old').value, n = $('pwd-new').value;
    if (!o || !n) { msg.className = 'pwd-msg err'; msg.textContent = 'Заполните оба'; return; }
    if (n.length < 6) { msg.className = 'pwd-msg err'; msg.textContent = 'Минимум 6'; return; }
    msg.className = 'pwd-msg';
    msg.innerHTML = '<span class="spinner"></span>...';
    try {
      var r = await fetch(API + '/change-password', {
        method: 'POST',
        headers: jsonAuthHeaders(),
        body: JSON.stringify({ old_password: o, new_password: n })
      });
      var d = await r.json();
      if (!r.ok) { msg.className = 'pwd-msg err'; msg.textContent = d.error; return; }
      msg.className = 'pwd-msg ok';
      msg.textContent = 'Готово!';
      $('pwd-old').value = '';
      $('pwd-new').value = '';
      setTimeout(function () { msg.textContent = ''; }, 3000);
    } catch (_) { msg.className = 'pwd-msg err'; msg.textContent = 'Ошибка'; }
  });

  // Приватность — отправляется на сервер
  $('privacy-guests').addEventListener('change', async function () {
    try {
      var r = await fetch(API + '/profile/privacy', {
        method: 'POST',
        headers: jsonAuthHeaders(),
        body: JSON.stringify({ is_private: this.checked })
      });
      var d = await r.json();
      if (r.ok) {
        CU.is_private = d.is_private;
        saveU();
      }
    } catch (_) { }
  });

  // ═══════ Публикация поста ═══════

  $pf.addEventListener('change', function () {
    $fl.textContent = this.files[0] ? this.files[0].name : '';
  });

  $('btn-publish').addEventListener('click', async function () {
    var t = $pt.value.trim(), f = $pf.files[0];
    if (!t && !f) { $pm.className = 'post-form-msg err'; $pm.textContent = 'Напишите что-нибудь'; return; }
    $pm.className = 'post-form-msg';
    $pm.innerHTML = '<span class="spinner"></span>...';
    this.disabled = true;
    var fd = new FormData();
    if (t) fd.append('text', t);
    if (f) fd.append('media', f);
    try {
      var r = await fetch(API + '/posts/create', { method: 'POST', headers: authHeaders(), body: fd });
      var d = await r.json();
      if (!r.ok) { $pm.className = 'post-form-msg err'; $pm.textContent = d.error; return; }
      $pm.className = 'post-form-msg ok';
      $pm.textContent = 'Опубликовано!';
      $pt.value = '';
      $pf.value = '';
      $fl.textContent = '';
      setTimeout(function () { $pm.textContent = ''; }, 2000);
      loadFeed();
    } catch (_) { $pm.className = 'post-form-msg err'; $pm.textContent = 'Ошибка'; }
    finally { $('btn-publish').disabled = false; }
  });

  // ═══════ Хранение сессии ═══════

  function saveU() {
    localStorage.setItem('token', TOKEN);
    localStorage.setItem('userId', CU.id);
    localStorage.setItem('userEmail', CU.email);
    localStorage.setItem('userRole', CU.role || 'user');
    localStorage.setItem('userNickname', CU.nickname || '');
    localStorage.setItem('userStatusText', CU.status_text || '');
    localStorage.setItem('userAvatarUrl', CU.avatar_url || '');
    localStorage.setItem('userIsPrivate', CU.is_private || 0);
    if (CU.created_at) localStorage.setItem('userCreatedAt', CU.created_at);
  }

  function showM() {
    $as.style.display = 'none';
    $ms.style.display = 'block';
    $he.textContent = CU.nickname || CU.email;
    sw(0);
    updateNotifBadge();
  }

  // Авто-вход из localStorage
  (function () {
    var id = localStorage.getItem('userId');
    var em = localStorage.getItem('userEmail');
    var tk = localStorage.getItem('token');
    if (id && em && tk) {
      CU = {
        id: Number(id),
        email: em,
        role: localStorage.getItem('userRole') || 'user',
        nickname: localStorage.getItem('userNickname') || '',
        status_text: localStorage.getItem('userStatusText') || '',
        avatar_url: localStorage.getItem('userAvatarUrl') || '',
        is_private: Number(localStorage.getItem('userIsPrivate')) || 0,
        created_at: localStorage.getItem('userCreatedAt') || ''
      };
      TOKEN = tk;
      showM();
    }
  })();

})();
