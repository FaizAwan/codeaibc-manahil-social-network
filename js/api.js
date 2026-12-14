/* Simulated backend API. Every method validates session, role and tenant
   ownership before touching data — mirroring what a real server does. */
(function () {
  const S = window.Store, db = S.db;
  const SESSION_KEY = 'nc_session';
  const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));
  const fail = (msg, code = 400) => Promise.reject(Object.assign(new Error(msg), { code }));

  /* --- password hashing (SHA-256 via WebCrypto; bcrypt on a real server) --- */
  async function hash(pw) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('nc::' + pw));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function getSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY));
      if (s && s.exp > Date.now()) return s;
    } catch (e) {}
    return null;
  }
  function setSession(user) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      userId: user.id, tenantId: user.tenant_id, role: user.role,
      exp: Date.now() + 1000 * 60 * 60 * 8
    }));
  }

  function requireAuth(roles) {
    const s = getSession();
    if (!s) throw Object.assign(new Error('Please log in.'), { code: 401 });
    const user = db.users.find(u => u.id === s.userId);
    if (!user || user.status !== 'active') throw Object.assign(new Error('Account unavailable.'), { code: 401 });
    if (roles && !roles.includes(user.role)) throw Object.assign(new Error('You do not have permission for this action.'), { code: 403 });
    return user;
  }
  // Tenant ownership check: every tenant-scoped record must belong to caller
  function ownTenant(user, tenantId) {
    if (user.role === 'superadmin') return;
    if (!tenantId || tenantId !== user.tenant_id) throw Object.assign(new Error('Access denied: cross-tenant data.'), { code: 403 });
  }
  function tenantBlocked(user) {
    if (user.role === 'superadmin') return null;
    const t = db.tenants.find(x => x.id === user.tenant_id);
    if (!t) return 'Tenant not found.';
    if (t.status === 'blocked' || new Date(t.expires_at) < new Date()) return 'expired';
    return null;
  }
  const pub = u => ({ id: u.id, name: u.name, username: u.username || '', avatar: (db.profiles.find(p => p.user_id === u.id) || {}).avatar || '', role: u.role });

  const API = {
    /* ---------- auth ---------- */
    async login(identifier, password) {
      await wait(250);
      const id = String(identifier).toLowerCase().trim();
      // Match by email OR unique username
      const u = db.users.find(x =>
        (x.email.toLowerCase() === id) ||
        (x.username && x.username.toLowerCase() === id));
      if (!u || u.pass !== password) return fail('Incorrect email/username or password.', 401);
      if (u.status !== 'active') return fail('This account has been blocked.', 403);
      setSession(u);
      return { role: u.role, tenantId: u.tenant_id };
    },
    async signupTenant({ tenant, name, username, email, password, plan }) {
      await wait(300);
      if (!tenant || tenant.length < 3) return fail('Community name must be at least 3 characters.');
      if (!name || name.trim().length < 2) return fail('Please enter your full name.');
      username = String(username || '').trim();
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return fail('Username must be 3–20 characters: letters, numbers and _ only.');
      // Uniqueness check (case-insensitive) — the "unique name" rule
      if (db.users.some(u => (u.username || '').toLowerCase() === username.toLowerCase())) {
        return fail('That username is already taken. Please choose another.');
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Please enter a valid email.');
      if (!password || password.length < 8) return fail('Password must be at least 8 characters.');
      if (db.users.some(u => u.email.toLowerCase() === email.toLowerCase())) return fail('That email is already registered.');
      const tid = S.uid(), uid = S.uid();
      db.tenants.push({ id: tid, name: tenant.trim(), plan_id: plan, status: 'active',
        trial_ends: new Date(Date.now() + 14 * 864e5).toISOString(),
        expires_at: new Date(Date.now() + 14 * 864e5).toISOString(), created_at: S.now() });
      db.users.push({ id: uid, tenant_id: tid, name: name.trim(), username: username, email: email.toLowerCase(), pass: password, role: 'admin', status: 'active', privacy: { posts: 'public', friends: 'everyone', messages: 'friends' }, created_at: S.now() });
      S.save();
      setSession(db.users[db.users.length - 1]);
      return { role: 'admin', tenantId: tid };
    },
    logout() { localStorage.removeItem(SESSION_KEY); },
    async me() {
      await wait(60);
      const user = requireAuth();
      return { user: { ...pub(user), email: user.email, bio: user.bio || '', privacy: user.privacy || { posts: 'public', friends: 'everyone', messages: 'friends' } }, blocked: tenantBlocked(user) };
    },

    /* ---------- feed & posts ---------- */
    async feed(offset = 0, limit = 8) {
      await wait();
      const user = requireAuth();
      if (tenantBlocked(user)) return fail('Subscription expired.', 402);
      ownTenant(user, user.tenant_id);
      const friendIds = db.friendships.filter(f => f.status === 'accepted' && (f.requester_id === user.id || f.addressee_id === user.id))
        .map(f => f.requester_id === user.id ? f.addressee_id : f.requester_id);
      const visible = db.posts.filter(p => p.tenant_id === user.tenant_id && p.status === 'approved' &&
        (p.user_id === user.id || p.privacy === 'public' || (p.privacy === 'friends' && friendIds.includes(p.user_id))))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const page = visible.slice(offset, offset + limit);
      const stories = db.stories.filter(s => s.tenant_id === user.tenant_id && new Date(s.expires_at) > new Date());
      return {
        posts: page.map(p => this._decoratePost(p, user)),
        stories: stories.map(s => ({ ...s, user: pub(db.users.find(u => u.id === s.user_id)) })),
        total: visible.length, hasMore: offset + limit < visible.length
      };
    },
    _decoratePost(p, user) {
      const author = db.users.find(u => u.id === p.user_id);
      return { ...p, user: pub(author), likes: db.likes.filter(l => l.post_id === p.id).length,
        liked: db.likes.some(l => l.post_id === p.id && l.user_id === user.id),
        comments: db.comments.filter(c => c.post_id === p.id && c.status === 'approved').length };
    },
    async createPost({ text, media, media_type, privacy }) {
      await wait(180);
      const user = requireAuth(['user', 'admin', 'moderator']);
      if (tenantBlocked(user)) return fail('Subscription expired.', 402);
      text = String(text || '').trim();
      if (!text && !media) return fail('Write something or attach a photo/video.');
      if (text.length > 2000) return fail('Posts are limited to 2000 characters.');
      const banned = db.banned_words.find(w => text.toLowerCase().includes(w));
      const p = { id: S.uid(), tenant_id: user.tenant_id, user_id: user.id, text, media: media || '', media_type: media_type || '',
        privacy: ['public', 'friends', 'only_me'].includes(privacy) ? privacy : 'public',
        status: banned ? 'flagged' : 'approved', created_at: S.now(), edited: false };
      db.posts.push(p);
      if (banned) db.moderation_queue.push({ id: S.uid(), tenant_id: user.tenant_id, item_type: 'post', item_id: p.id, reason: 'Banned word: ' + banned, status: 'pending', created_at: S.now() });
      S.save();
      return { post: this._decoratePost(p, user), flagged: !!banned };
    },
    async updatePost(id, { text, privacy }) {
      await wait();
      const user = requireAuth();
      const p = db.posts.find(x => x.id === id);
      if (!p) return fail('Post not found.', 404);
      ownTenant(user, p.tenant_id);
      if (p.user_id !== user.id && user.role === 'user') return fail('You can only edit your own posts.', 403);
      if (text != null) { if (!text.trim()) return fail('Post text cannot be empty.'); p.text = text.trim(); }
      if (privacy) p.privacy = privacy;
      p.edited = true; S.save();
      return { post: this._decoratePost(p, user) };
    },
    async deletePost(id) {
      await wait();
      const user = requireAuth();
      const p = db.posts.find(x => x.id === id);
      if (!p) return fail('Post not found.', 404);
      ownTenant(user, p.tenant_id);
      if (p.user_id !== user.id && !['admin', 'moderator'].includes(user.role)) return fail('Not allowed.', 403);
      db.posts = db.posts.filter(x => x.id !== id);
      db.comments = db.comments.filter(c => c.post_id !== id);
      db.likes = db.likes.filter(l => l.post_id !== id);
      S.save(); return { ok: true };
    },
    async toggleLike(postId) {
      await wait(80);
      const user = requireAuth();
      const p = db.posts.find(x => x.id === postId);
      if (!p) return fail('Post not found.', 404);
      ownTenant(user, p.tenant_id);
      const existing = db.likes.find(l => l.post_id === postId && l.user_id === user.id);
      if (existing) db.likes = db.likes.filter(l => l !== existing);
      else {
        db.likes.push({ id: S.uid(), tenant_id: user.tenant_id, post_id: postId, user_id: user.id, created_at: S.now() });
        if (p.user_id !== user.id) this._notify(p.user_id, 'like', postId, pub(user).name + ' liked your post.');
      }
      S.save(); return { liked: !existing, count: db.likes.filter(l => l.post_id === postId).length };
    },
    async addComment(postId, text) {
      await wait(120);
      const user = requireAuth();
      const p = db.posts.find(x => x.id === postId);
      if (!p) return fail('Post not found.', 404);
      ownTenant(user, p.tenant_id);
      text = String(text || '').trim();
      if (!text) return fail('Comment cannot be empty.');
      const c = { id: S.uid(), tenant_id: user.tenant_id, post_id: postId, user_id: user.id, text, status: 'approved', created_at: S.now() };
      db.comments.push(c);
      if (p.user_id !== user.id) this._notify(p.user_id, 'comment', postId, pub(user).name + ' commented on your post.');
      S.save();
      return { comment: { ...c, user: pub(user) } };
    },
    async listComments(postId) {
      await wait(80);
      const user = requireAuth();
      const p = db.posts.find(x => x.id === postId);
      if (!p) return fail('Post not found.', 404);
      ownTenant(user, p.tenant_id);
      return { comments: db.comments.filter(c => c.post_id === postId && c.status === 'approved')
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
        .map(c => ({ ...c, user: pub(db.users.find(u => u.id === c.user_id)) })) };
    },
    async deleteComment(id) {
      await wait();
      const user = requireAuth();
      const c = db.comments.find(x => x.id === id);
      if (!c) return fail('Comment not found.', 404);
      ownTenant(user, c.tenant_id);
      if (c.user_id !== user.id && !['admin', 'moderator'].includes(user.role)) return fail('Not allowed.', 403);
      db.comments = db.comments.filter(x => x.id !== id); S.save(); return { ok: true };
    },
    async sharePost(postId, text) {
      await wait();
      const user = requireAuth();
      const p = db.posts.find(x => x.id === postId);
      if (!p) return fail('Post not found.', 404);
      ownTenant(user, p.tenant_id);
      const np = { id: S.uid(), tenant_id: user.tenant_id, user_id: user.id,
        text: (text || '').trim() + (text ? '\n\n' : '') + '↻ Shared from ' + pub(db.users.find(u => u.id === p.user_id)).name + ': "' + p.text.slice(0, 140) + '"',
        media: '', media_type: '', privacy: 'public', status: 'approved', created_at: S.now(), edited: false };
      db.posts.push(np); S.save();
      return { post: this._decoratePost(np, user) };
    },

    /* ---------- stories ---------- */
    async addStory({ text, media }) {
      await wait();
      const user = requireAuth(['user', 'admin', 'moderator']);
      if (!text && !media) return fail('Add text or a photo for your story.');
      const s = { id: S.uid(), tenant_id: user.tenant_id, user_id: user.id, text: text || '', media: media || '',
        views: [], created_at: S.now(), expires_at: new Date(Date.now() + 864e5).toISOString() };
      db.stories.push(s); S.save(); return { ok: true };
    },
    async viewStory(id) {
      await wait(60);
      const user = requireAuth();
      const s = db.stories.find(x => x.id === id);
      if (!s) return fail('Story not found.', 404);
      ownTenant(user, s.tenant_id);
      if (!s.views.includes(user.id)) s.views.push(user.id);
      S.save(); return { views: s.views.length };
    },

    /* ---------- friends ---------- */
    async friendsData() {
      await wait();
      const user = requireAuth();
      const all = db.friendships.filter(f => f.tenant_id === user.tenant_id);
      const ids = all.filter(f => f.status === 'accepted' && (f.requester_id === user.id || f.addressee_id === user.id))
        .map(f => f.requester_id === user.id ? f.addressee_id : f.requester_id);
      const incoming = all.filter(f => f.status === 'pending' && f.addressee_id === user.id);
      const outgoing = all.filter(f => f.status === 'pending' && f.requester_id === user.id);
      const known = new Set([user.id, ...ids, ...incoming.map(f => f.requester_id), ...outgoing.map(f => f.addressee_id)]);
      const suggestions = db.users.filter(u => u.tenant_id === user.tenant_id && u.role === 'user' && !known.has(u.id)).map(pub);
      return {
        friends: ids.map(i => pub(db.users.find(u => u.id === i))),
        incoming: incoming.map(f => ({ req: f, user: pub(db.users.find(u => u.id === f.requester_id)) })),
        outgoing: outgoing.map(f => ({ req: f, user: pub(db.users.find(u => u.id === f.addressee_id)) })),
        suggestions
      };
    },
    async friendAction(action, userId) {
      await wait(120);
      const user = requireAuth();
      const target = db.users.find(u => u.id === userId);
      if (!target || target.tenant_id !== user.tenant_id) return fail('User not found in your community.', 404);
      const find = () => db.friendships.find(f => f.tenant_id === user.tenant_id &&
        ((f.requester_id === user.id && f.addressee_id === userId) || (f.requester_id === userId && f.addressee_id === user.id)));
      if (action === 'request') {
        if (find()) return fail('A request already exists.');
        const f = { id: S.uid(), tenant_id: user.tenant_id, requester_id: user.id, addressee_id: userId, status: 'pending', created_at: S.now() };
        db.friendships.push(f);
        this._notify(userId, 'friend_request', f.id, pub(user).name + ' sent you a friend request.');
      } else if (action === 'accept' || action === 'reject') {
        const f = db.friendships.find(x => x.requester_id === userId && x.addressee_id === user.id && x.status === 'pending');
        if (!f) return fail('No pending request.', 404);
        f.status = action === 'accept' ? 'accepted' : 'rejected';
        if (action === 'accept') this._notify(userId, 'friend_accept', f.id, pub(user).name + ' accepted your friend request.');
      } else if (action === 'cancel') {
        db.friendships = db.friendships.filter(x => !(x.requester_id === user.id && x.addressee_id === userId && x.status === 'pending'));
      } else if (action === 'unfriend') {
        db.friendships = db.friendships.filter(x => x !== find());
      } else if (action === 'block') {
        db.friendships = db.friendships.filter(x => x !== find());
        target.status = 'blocked_by_' + user.id;
      }
      S.save(); return { ok: true };
    },

    /* ---------- profile ---------- */
    async profile(userId) {
      await wait();
      const user = requireAuth();
      const target = db.users.find(u => u.id === (userId || user.id));
      if (!target || target.tenant_id !== user.tenant_id) return fail('User not found.', 404);
      const prof = db.profiles.find(p => p.user_id === target.id) || {};
      const posts = db.posts.filter(p => p.tenant_id === user.tenant_id && p.user_id === target.id && p.status === 'approved')
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map(p => this._decoratePost(p, user));
      const isSelf = target.id === user.id;
      const privacy = target.privacy || {};
      if (!isSelf && privacy.posts === 'friends') {
        const fs = db.friendships.some(f => f.status === 'accepted' && f.tenant_id === user.tenant_id &&
          ((f.requester_id === user.id && f.addressee_id === target.id) || (f.requester_id === target.id && f.addressee_id === user.id)));
        if (!fs) return { user: { ...pub(target), bio: target.bio || '' }, posts: [], restricted: true };
      }
      return { user: { ...pub(target), bio: target.bio || '', location: prof.location || '', works_at: prof.works_at || '' }, posts, isSelf };
    },
    async updateProfile({ name, bio, location, works_at, avatar, privacy }) {
      await wait();
      const user = requireAuth();
      if (name !== undefined) { if (!name.trim()) return fail('Name cannot be empty.'); user.name = name.trim(); }
      if (bio !== undefined) user.bio = String(bio).slice(0, 300);
      let prof = db.profiles.find(p => p.user_id === user.id);
      if (!prof) { prof = { id: S.uid(), tenant_id: user.tenant_id, user_id: user.id }; db.profiles.push(prof); }
      if (location !== undefined) prof.location = location;
      if (works_at !== undefined) prof.works_at = works_at;
      if (avatar !== undefined) prof.avatar = avatar;
      if (privacy) user.privacy = privacy;
      S.save(); return { ok: true };
    },

    /* ---------- messaging ---------- */
    async conversations() {
      await wait(80);
      const user = requireAuth();
      const mine = db.messages.filter(m => m.tenant_id === user.tenant_id && (m.from_id === user.id || m.to_id === user.id));
      const byPeer = {};
      mine.forEach(m => {
        const peer = m.from_id === user.id ? m.to_id : m.from_id;
        if (!byPeer[peer] || new Date(m.created_at) > new Date(byPeer[peer].created_at)) byPeer[peer] = m;
      });
      const unread = {};
      mine.forEach(m => { if (m.to_id === user.id && !m.read) unread[m.from_id] = (unread[m.from_id] || 0) + 1; });
      return { conversations: Object.keys(byPeer).map(peer => ({
        peer: pub(db.users.find(u => u.id === peer)), last: byPeer[peer].text, at: byPeer[peer].created_at, unread: unread[peer] || 0
      })).sort((a, b) => new Date(b.at) - new Date(a.at)) };
    },
    async thread(peerId) {
      await wait(80);
      const user = requireAuth();
      const peer = db.users.find(u => u.id === peerId);
      if (!peer || peer.tenant_id !== user.tenant_id) return fail('User not found.', 404);
      db.messages.filter(m => m.tenant_id === user.tenant_id && m.from_id === peerId && m.to_id === user.id).forEach(m => m.read = true);
      S.save();
      const msgs = db.messages.filter(m => m.tenant_id === user.tenant_id &&
        ((m.from_id === user.id && m.to_id === peerId) || (m.from_id === peerId && m.to_id === user.id)))
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      return { peer: pub(peer), messages: msgs };
    },
    async sendMessage(peerId, text) {
      await wait(100);
      const user = requireAuth();
      const peer = db.users.find(u => u.id === peerId);
      if (!peer || peer.tenant_id !== user.tenant_id) return fail('User not found.', 404);
      text = String(text || '').trim();
      if (!text) return fail('Message cannot be empty.');
      if (text.length > 1000) return fail('Message too long (max 1000).');
      const privacy = peer.privacy || {};
      if ((privacy.messages === 'friends')) {
        const fs = db.friendships.some(f => f.status === 'accepted' && f.tenant_id === user.tenant_id &&
          ((f.requester_id === user.id && f.addressee_id === peerId) || (f.requester_id === peerId && f.addressee_id === user.id)));
        if (!fs && user.role === 'user') return fail('This member only accepts messages from friends.');
      }
      const m = { id: S.uid(), tenant_id: user.tenant_id, from_id: user.id, to_id: peerId, text, read: false, created_at: S.now() };
      db.messages.push(m);
      this._notify(peerId, 'message', m.id, pub(user).name + ' sent you a message.');
      S.save(); return { message: m };
    },

    /* ---------- notifications ---------- */
    _notify(userId, type, refId, text) {
      const target = db.users.find(u => u.id === userId);
      if (!target) return;
      db.notifications.push({ id: S.uid(), tenant_id: target.tenant_id, user_id: userId, type, actor_id: '', ref_id: refId, text, read: false, created_at: S.now() });
    },
    async notifications() {
      await wait(60);
      const user = requireAuth();
      const list = db.notifications.filter(n => n.tenant_id === user.tenant_id && n.user_id === user.id)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 30);
      return { notifications: list, unread: list.filter(n => !n.read).length };
    },
    async markRead(id) {
      await wait(50);
      const user = requireAuth();
      const n = db.notifications.find(x => x.id === id && x.user_id === user.id);
      if (n) { n.read = true; S.save(); }
      return { ok: true };
    },
    async markAllRead() {
      const user = requireAuth();
      db.notifications.filter(n => n.user_id === user.id).forEach(n => n.read = true);
      S.save(); return { ok: true };
    },

    /* ---------- groups ---------- */
    async groups() {
      await wait();
      const user = requireAuth();
      const list = db.groups.filter(g => g.tenant_id === user.tenant_id).map(g => {
        const members = db.group_members.filter(m => m.group_id === g.id);
        return { ...g, member_count: members.length, joined: members.some(m => m.user_id === user.id) };
      });
      return { groups: list };
    },
    async createGroup({ name, description }) {
      await wait();
      const user = requireAuth(['user', 'admin', 'moderator']);
      name = String(name || '').trim();
      if (name.length < 3) return fail('Group name must be at least 3 characters.');
      const g = { id: S.uid(), tenant_id: user.tenant_id, name, description: String(description || '').slice(0, 500), cover: '', created_by: user.id, created_at: S.now() };
      db.groups.push(g);
      db.group_members.push({ id: S.uid(), tenant_id: user.tenant_id, group_id: g.id, user_id: user.id, role: 'owner' });
      S.save(); return { group: g };
    },
    async groupAction(action, groupId) {
      await wait(100);
      const user = requireAuth();
      const g = db.groups.find(x => x.id === groupId);
      if (!g || g.tenant_id !== user.tenant_id) return fail('Group not found.', 404);
      const mem = () => db.group_members.find(m => m.group_id === groupId && m.user_id === user.id);
      if (action === 'join') { if (!mem()) db.group_members.push({ id: S.uid(), tenant_id: user.tenant_id, group_id: groupId, user_id: user.id, role: 'member' }); }
      else if (action === 'leave') {
        const m = mem();
        if (m && m.role === 'owner') return fail('Owners cannot leave their own group.');
        db.group_members = db.group_members.filter(x => x !== mem());
      } else if (action === 'delete') {
        if (g.created_by !== user.id && !['admin', 'moderator'].includes(user.role)) return fail('Not allowed.', 403);
        db.groups = db.groups.filter(x => x.id !== groupId);
        db.group_members = db.group_members.filter(m => m.group_id !== groupId);
      }
      S.save(); return { ok: true };
    },
    async groupFeed(groupId) {
      await wait();
      const user = requireAuth();
      const g = db.groups.find(x => x.id === groupId);
      if (!g || g.tenant_id !== user.tenant_id) return fail('Group not found.', 404);
      const members = db.group_members.filter(m => m.group_id === groupId).map(m => ({ ...m, user: pub(db.users.find(u => u.id === m.user_id)) }));
      const posts = db.posts.filter(p => p.tenant_id === user.tenant_id && p.status === 'approved' && p.text && p.user_id && members.some(m => m.user_id === p.user_id))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 10).map(p => this._decoratePost(p, user));
      return { group: g, members, posts, joined: members.some(m => m.user_id === user.id) };
    },

    /* ---------- search ---------- */
    async search(q) {
      await wait(150);
      const user = requireAuth();
      q = String(q || '').trim().toLowerCase();
      if (!q) return { users: [], posts: [], groups: [] };
      const match = s => String(s || '').toLowerCase().includes(q);
      return {
        users: db.users.filter(u => u.tenant_id === user.tenant_id && u.role === 'user' && (match(u.name) || match(u.username) || match(u.bio))).slice(0, 8).map(pub),
        posts: db.posts.filter(p => p.tenant_id === user.tenant_id && p.status === 'approved' && match(p.text)).slice(0, 8).map(p => this._decoratePost(p, user)),
        groups: db.groups.filter(g => g.tenant_id === user.tenant_id && match(g.name)).slice(0, 8)
      };
    },

    /* ---------- moderation (moderator/admin) ---------- */
    async modQueue() {
      await wait();
      const user = requireAuth(['moderator', 'admin']);
      const items = db.moderation_queue.filter(m => m.tenant_id === user.tenant_id && m.status === 'pending').map(m => {
        let item = null;
        if (m.item_type === 'post') { const p = db.posts.find(x => x.id === m.item_id); item = p ? { text: p.text, user: pub(db.users.find(u => u.id === p.user_id)) } : null; }
        if (m.item_type === 'comment') { const c = db.comments.find(x => x.id === m.item_id); item = c ? { text: c.text, user: pub(db.users.find(u => u.id === c.user_id)) } : null; }
        return { ...m, item };
      }).filter(m => m.item);
      return { items };
    },
    async modAction(id, action) {
      await wait();
      const user = requireAuth(['moderator', 'admin']);
      const m = db.moderation_queue.find(x => x.id === id);
      if (!m || m.tenant_id !== user.tenant_id) return fail('Queue item not found.', 404);
      m.status = action; m.handled_by = user.id;
      if (action === 'removed') {
        if (m.item_type === 'post') db.posts = db.posts.filter(p => p.id !== m.item_id);
        if (m.item_type === 'comment') db.comments = db.comments.filter(c => c.id !== m.item_id);
      } else if (m.item_type === 'post') {
        const p = db.posts.find(x => x.id === m.item_id);
        if (p) p.status = action === 'approved' ? 'approved' : 'rejected';
      } else if (m.item_type === 'comment') {
        const c = db.comments.find(x => x.id === m.item_id);
        if (c) c.status = action === 'approved' ? 'approved' : 'rejected';
      }
      S.save(); return { ok: true };
    },

    /* ---------- tenant admin ---------- */
    async adminStats() {
      await wait();
      const user = requireAuth(['admin', 'moderator']);
      const tid = user.tenant_id;
      const t = db.tenants.find(x => x.id === tid);
      const days = [...Array(7)].map((_, i) => {
        const d = new Date(Date.now() - (6 - i) * 864e5);
        const key = d.toISOString().slice(0, 10);
        return { label: d.toLocaleDateString('en', { weekday: 'short' }),
          posts: db.posts.filter(p => p.tenant_id === tid && p.created_at.slice(0, 10) === key).length,
          signups: db.users.filter(u => u.tenant_id === tid && u.created_at.slice(0, 10) === key).length };
      });
      return {
        totals: {
          users: db.users.filter(u => u.tenant_id === tid).length,
          posts: db.posts.filter(p => p.tenant_id === tid).length,
          comments: db.comments.filter(c => c.tenant_id === tid).length,
          messages: db.messages.filter(m => m.tenant_id === tid).length,
          groups: db.groups.filter(g => g.tenant_id === tid).length,
          pending: db.moderation_queue.filter(m => m.tenant_id === tid && m.status === 'pending').length
        },
        tenant: t, activity: days
      };
    },
    async tenantUsers() {
      await wait();
      const user = requireAuth(['admin']);
      return { users: db.users.filter(u => u.tenant_id === user.tenant_id).map(u => ({ id: u.id, name: u.name, username: u.username || '', email: u.email, role: u.role, status: u.status, created_at: u.created_at })) };
    },
    async tenantUserSave({ id, name, email, role, password }) {
      await wait();
      const user = requireAuth(['admin']);
      if (id) {
        const u = db.users.find(x => x.id === id && x.tenant_id === user.tenant_id);
        if (!u) return fail('User not found.', 404);
        if (u.id === user.id && role && role !== 'admin') return fail('You cannot demote yourself.');
        if (name) u.name = name.trim();
        if (role && ['admin', 'moderator', 'user'].includes(role)) u.role = role;
        if (password) { if (password.length < 8) return fail('Password must be at least 8 characters.'); u.pass = password; }
      } else {
        if (!name || !email || !password) return fail('Name, email and password are required.');
        if (password.length < 8) return fail('Password must be at least 8 characters.');
        if (db.users.some(u => u.email.toLowerCase() === email.toLowerCase())) return fail('Email already in use.');
        db.users.push({ id: S.uid(), tenant_id: user.tenant_id, name: name.trim(), email: email.toLowerCase(), pass: password, role: role || 'user', status: 'active', created_at: S.now() });
      }
      S.save(); return { ok: true };
    },
    async tenantUserDelete(id) {
      await wait();
      const user = requireAuth(['admin']);
      if (id === user.id) return fail('You cannot delete your own account.');
      const u = db.users.find(x => x.id === id && x.tenant_id === user.tenant_id);
      if (!u) return fail('User not found.', 404);
      db.users = db.users.filter(x => x.id !== id); S.save(); return { ok: true };
    },

    /* ---------- payments (tenant side) ---------- */
    async renew({ method, reference, amount }) {
      await wait(250);
      const user = requireAuth(['admin']);
      const t = db.tenants.find(x => x.id === user.tenant_id);
      if (!t) return fail('Tenant not found.', 404);
      if (method === 'bank_transfer') {
        if (!reference || reference.trim().length < 5) return fail('Enter the bank transfer reference (min 5 characters).');
        db.payments.push({ id: S.uid(), tenant_id: t.id, amount_pkr: amount || 6000, method, reference: reference.trim(), status: 'pending', created_at: S.now() });
        S.save();
        return { status: 'pending', message: 'Payment submitted. The Super Admin will approve it shortly.' };
      }
      // Simulated gateway (JazzCash / EasyPaisa / card): 85% success in demo
      const ok = Math.random() > 0.15;
      db.payments.push({ id: S.uid(), tenant_id: t.id, amount_pkr: amount || 6000, method, reference: 'TXN-' + S.uid().toUpperCase(), status: ok ? 'success' : 'failed', created_at: S.now() });
      if (ok) { t.status = 'active'; t.expires_at = new Date(Date.now() + 30 * 864e5).toISOString(); }
      S.save();
      return ok ? { status: 'success', message: 'Payment successful! Subscription renewed for 30 days.' }
                : { status: 'failed', message: 'Payment failed at the gateway. Please try again.' };
    },
    async myPayments() {
      await wait();
      const user = requireAuth(['admin']);
      return { payments: db.payments.filter(p => p.tenant_id === user.tenant_id).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
        tenant: db.tenants.find(t => t.id === user.tenant_id) };
    },

    /* ---------- super admin ---------- */
    async saOverview() {
      await wait();
      requireAuth(['superadmin']);
      return {
        totals: {
          tenants: db.tenants.length, active: db.tenants.filter(t => t.status === 'active').length,
          revenue: db.payments.filter(p => p.status === 'success').reduce((s, p) => s + p.amount_pkr, 0),
          users: db.users.filter(u => u.role !== 'superadmin').length
        },
        pendingPayments: db.payments.filter(p => p.status === 'pending').map(p => ({ ...p, tenant: (db.tenants.find(t => t.id === p.tenant_id) || {}).name }))
      };
    },
    async saTenants() {
      await wait();
      requireAuth(['superadmin']);
      return { tenants: db.tenants.map(t => ({ ...t, plan: (db.plans.find(p => p.id === t.plan_id) || {}).name,
        users: db.users.filter(u => u.tenant_id === t.id).length })) };
    },
    async saTenantAction(id, action) {
      await wait();
      requireAuth(['superadmin']);
      const t = db.tenants.find(x => x.id === id);
      if (!t) return fail('Tenant not found.', 404);
      if (action === 'approve') t.status = 'active';
      if (action === 'block') t.status = 'blocked';
      if (action === 'unblock') t.status = 'active';
      if (action === 'delete') {
        db.tenants = db.tenants.filter(x => x.id !== id);
        const uid = u => u.tenant_id === id;
        db.users = db.users.filter(u => !uid(u)); db.posts = db.posts.filter(p => !uid(p));
        db.comments = db.comments.filter(c => !uid(c)); db.groups = db.groups.filter(g => !uid(g));
        db.messages = db.messages.filter(m => !uid(m)); db.payments = db.payments.filter(p => !uid(p));
      }
      S.save(); return { ok: true };
    },
    async saPlans() { await wait(); requireAuth(['superadmin']); return { plans: db.plans }; },
    async saPlanSave({ id, name, price_pkr, member_limit }) {
      await wait(); requireAuth(['superadmin']);
      if (!name || !price_pkr) return fail('Plan name and price are required.');
      if (id) { const p = db.plans.find(x => x.id === id); if (!p) return fail('Plan not found.', 404); Object.assign(p, { name, price_pkr: +price_pkr, member_limit: +member_limit || 500 }); }
      else db.plans.push({ id: S.uid(), name, price_pkr: +price_pkr, member_limit: +member_limit || 500 });
      S.save(); return { ok: true };
    },
    async saPlanDelete(id) { await wait(); requireAuth(['superadmin']); db.plans = db.plans.filter(p => p.id !== id); S.save(); return { ok: true }; },
    async saPaymentAction(id, action) {
      await wait(); requireAuth(['superadmin']);
      const p = db.payments.find(x => x.id === id);
      if (!p) return fail('Payment not found.', 404);
      p.status = action === 'approve' ? 'success' : 'rejected';
      if (action === 'approve') {
        const t = db.tenants.find(x => x.id === p.tenant_id);
        if (t) { t.status = 'active'; t.expires_at = new Date(Date.now() + 30 * 864e5).toISOString(); }
      }
      S.save(); return { ok: true };
    },

    /* ---------- public contact form ---------- */
    async contact({ name, email, message }) {
      await wait(300);
      if (!name || name.trim().length < 2) return fail('Please enter your name.');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '')) return fail('Please enter a valid email.');
      if (!message || message.trim().length < 10) return fail('Message must be at least 10 characters.');
      db.contact_messages.push({ id: S.uid(), name: name.trim(), email: email.trim(), message: message.trim(), created_at: S.now() });
      S.save(); return { ok: true };
    }
  };

  // Wrap every method so thrown auth/tenant errors become rejected promises
  const APIp = {};
  for (const k of Object.keys(API)) {
    APIp[k] = function (...args) {
      try { const r = API[k].apply(API, args); return r && r.then ? r : Promise.resolve(r); }
      catch (e) { return Promise.reject(e); }
    };
  }
  window.API = APIp;
})();