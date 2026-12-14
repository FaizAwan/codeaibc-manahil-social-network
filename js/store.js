/* Data layer: all tables persisted in localStorage (demo backend).
   In production these tables live in MySQL/PostgreSQL — see README. */
(function () {
  const KEY = 'nc_db_v1';
  const now = () => new Date().toISOString();
  const daysFromNow = (d) => new Date(Date.now() + d * 864e5).toISOString();

  function seed() {
    const t = now();
    return {
      tenants: [
        { id: 't1', name: 'Nova Demo Community', plan_id: 'pl1', status: 'active',
          trial_ends: daysFromNow(10), expires_at: daysFromNow(25), created_at: t },
        { id: 't2', name: 'Old Cricket Club', plan_id: 'pl1', status: 'blocked',
          trial_ends: daysFromNow(-20), expires_at: daysFromNow(-5), created_at: t }
      ],
      plans: [
        { id: 'pl1', name: 'Starter', price_pkr: 6000, member_limit: 500 },
        { id: 'pl2', name: 'Growth', price_pkr: 12000, member_limit: 5000 }
      ],
      payments: [
        { id: 'pay1', tenant_id: 't2', amount_pkr: 6000, method: 'bank_transfer',
          reference: 'HBL-883721', status: 'pending', created_at: t }
      ],
      users: [
        { id: 'u0', tenant_id: null, name: 'Super Admin', email: 'super@nova.pk', pass: 'password123', role: 'superadmin', status: 'active', created_at: t },
        { id: 'u1', tenant_id: 't1', name: 'Amna Admin', email: 'admin@nova.pk', pass: 'password123', role: 'admin', status: 'active', created_at: t },
        { id: 'u2', tenant_id: 't1', name: 'Omar Mod', email: 'mod@nova.pk', pass: 'password123', role: 'moderator', status: 'active', created_at: t },
        { id: 'u3', tenant_id: 't1', name: 'Sara User', email: 'sara@nova.pk', pass: 'password123', role: 'user', status: 'active', bio: 'Design lover from Lahore.', privacy: { posts: 'public', friends: 'everyone', messages: 'friends' }, created_at: t },
        { id: 'u4', tenant_id: 't1', name: 'Bilal Khan', email: 'bilal@nova.pk', pass: 'password123', role: 'user', status: 'active', bio: 'Cricket and chai.', privacy: { posts: 'public', friends: 'everyone', messages: 'everyone' }, created_at: t },
        { id: 'u5', tenant_id: 't1', name: 'Hina Ali', email: 'hina@nova.pk', pass: 'password123', role: 'user', status: 'active', bio: 'Photographer.', privacy: { posts: 'friends', friends: 'everyone', messages: 'friends' }, created_at: t },
        { id: 'u6', tenant_id: 't2', name: 'Club Admin', email: 'club@nova.pk', pass: 'password123', role: 'admin', status: 'active', created_at: t }
      ],
      profiles: [
        { id: 'pr1', tenant_id: 't1', user_id: 'u3', cover: '', avatar: '', location: 'Lahore', works_at: 'Pixel Studio' },
        { id: 'pr2', tenant_id: 't1', user_id: 'u4', cover: '', avatar: '', location: 'Karachi', works_at: 'Freelance' }
      ],
      posts: [
        { id: 'p1', tenant_id: 't1', user_id: 'u3', text: 'Welcome to our brand-new community space! Introduce yourself below 👋', media: '', media_type: '', privacy: 'public', status: 'approved', created_at: t, edited: false },
        { id: 'p2', tenant_id: 't1', user_id: 'u4', text: 'Match highlights from Sunday — what a finish!', media: '', media_type: '', privacy: 'public', status: 'approved', created_at: t, edited: false },
        { id: 'p3', tenant_id: 't1', user_id: 'u5', text: 'Sharing a few shots from the Eid photo walk.', media: '', media_type: '', privacy: 'friends', status: 'approved', created_at: t, edited: false },
        { id: 'p4', tenant_id: 't1', user_id: 'u4', text: 'Buy cheap followers at spam-link dot example!!', media: '', media_type: '', privacy: 'public', status: 'flagged', created_at: t, edited: false }
      ],
      comments: [
        { id: 'c1', tenant_id: 't1', post_id: 'p1', user_id: 'u4', text: 'Great to be here!', status: 'approved', created_at: t },
        { id: 'c2', tenant_id: 't1', post_id: 'p1', user_id: 'u5', text: 'Excited for this community.', status: 'approved', created_at: t }
      ],
      likes: [
        { id: 'l1', tenant_id: 't1', post_id: 'p1', user_id: 'u4', created_at: t },
        { id: 'l2', tenant_id: 't1', post_id: 'p1', user_id: 'u5', created_at: t }
      ],
      friendships: [
        { id: 'f1', tenant_id: 't1', requester_id: 'u3', addressee_id: 'u4', status: 'accepted', created_at: t },
        { id: 'f2', tenant_id: 't1', requester_id: 'u5', addressee_id: 'u3', status: 'pending', created_at: t }
      ],
      messages: [
        { id: 'm1', tenant_id: 't1', from_id: 'u4', to_id: 'u3', text: 'Hey Sara, did you see the new feed?', read: false, created_at: t },
        { id: 'm2', tenant_id: 't1', from_id: 'u3', to_id: 'u4', text: 'Yes! Looks great.', read: true, created_at: t }
      ],
      notifications: [
        { id: 'n1', tenant_id: 't1', user_id: 'u3', type: 'like', actor_id: 'u4', ref_id: 'p1', text: 'Bilal Khan liked your post.', read: false, created_at: t },
        { id: 'n2', tenant_id: 't1', user_id: 'u3', type: 'friend_request', actor_id: 'u5', ref_id: 'f2', text: 'Hina Ali sent you a friend request.', read: false, created_at: t }
      ],
      groups: [
        { id: 'g1', tenant_id: 't1', name: 'Design Pakistan', description: 'UI/UX chatter for Pakistani designers.', cover: '', created_by: 'u3', created_at: t },
        { id: 'g2', tenant_id: 't1', name: 'Weekend Cricket', description: 'Pickup matches every Sunday.', cover: '', created_by: 'u4', created_at: t }
      ],
      group_members: [
        { id: 'gm1', tenant_id: 't1', group_id: 'g1', user_id: 'u3', role: 'owner' },
        { id: 'gm2', tenant_id: 't1', group_id: 'g1', user_id: 'u4', role: 'member' },
        { id: 'gm3', tenant_id: 't1', group_id: 'g2', user_id: 'u4', role: 'owner' }
      ],
      stories: [
        { id: 's1', tenant_id: 't1', user_id: 'u4', text: 'Sunday match day ☀️', media: '', views: [], created_at: t, expires_at: daysFromNow(1) }
      ],
      contact_messages: [],
      moderation_queue: [
        { id: 'mq1', tenant_id: 't1', item_type: 'post', item_id: 'p4', reason: 'Banned word: spam', status: 'pending', created_at: t }
      ],
      banned_words: ['spam', 'scam', 'fake followers']
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* corrupted store: reseed */ }
    const db = seed();
    save(db);
    return db;
  }
  function save(db) {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { console.error('Storage full', e); }
  }
  const DB = load();
  window.Store = { db: DB, save: () => save(DB), uid: () => 'x' + Math.random().toString(36).slice(2, 9), now };
})();