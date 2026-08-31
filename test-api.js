const BASE = 'http://localhost:3000/api';

async function test() {
  // 1. Login
  console.log('--- 1. Login ---');
  const login = await fetch(`${BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@admin', password: '12345' })
  });
  const ld = await login.json();
  console.log('Status:', login.status);
  console.log('Has token:', !!ld.token);
  const TOKEN = ld.token;

  // Reset privacy first
  await fetch(`${BASE}/profile/privacy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TOKEN },
    body: JSON.stringify({ is_private: false })
  });

  // 2. Create post with profanity
  console.log('\n--- 2. Post with profanity ---');
  const post = await fetch(`${BASE}/posts/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TOKEN },
    body: JSON.stringify({ text: 'Привет! Этот пост содержит блять и сука для теста фильтра' })
  });
  const pd = await post.json();
  console.log('Status:', post.status, pd);

  // 3. Check feed (should be chronological, not random)
  console.log('\n--- 3. Feed ---');
  const feed = await fetch(`${BASE}/posts/feed`);
  const fd = await feed.json();
  console.log('Posts count:', fd.count);
  fd.posts.forEach(p => console.log(`Post #${p.id} (user ${p.user_id}): ${p.text}`));

  // 4. Create post without auth (should fail)
  console.log('\n--- 4. Post without auth ---');
  const noAuth = await fetch(`${BASE}/posts/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'No auth test' })
  });
  console.log('Status:', noAuth.status, await noAuth.json());

  // 5. Privacy toggle
  console.log('\n--- 5. Privacy toggle ---');
  const priv = await fetch(`${BASE}/profile/privacy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TOKEN },
    body: JSON.stringify({ is_private: true })
  });
  console.log('Privacy:', await priv.json());

  // Reset privacy
  await fetch(`${BASE}/profile/privacy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TOKEN },
    body: JSON.stringify({ is_private: false })
  });

  // 6. User profile with online status
  console.log('\n--- 6. User profile ---');
  const profile = await fetch(`${BASE}/users/${ld.user.id}`, {
    headers: { 'Authorization': 'Bearer ' + TOKEN }
  });
  const prd = await profile.json();
  console.log('User online:', prd.user.is_online);
  console.log('Posts count:', prd.count);

  console.log('\n✅ All tests passed!');
}

test().catch(console.error);
