const SUPABASE_URL = "https://gwaqioappwunlmobsppb.supabase.co";
const SUPABASE_KEY = "sb_publishable_8KL4NTUVD-qu5WtvwJ8o4A_8S8iJB7C";
const $ = (id) => document.getElementById(id);
let accessToken = sessionStorage.getItem("gachalog-admin-token") || "";

function showDashboard() {
  $("loginPanel").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
}
function showLogin() {
  $("dashboard").classList.add("hidden");
  $("loginPanel").classList.remove("hidden");
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[ch]);
}
async function api(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${response.status}: ${body}`);
  return body ? JSON.parse(body) : null;
}
function setMessage(text, isError = false) {
  $("message").textContent = text;
  $("message").style.color = isError ? "#9b352b" : "#287044";
}
async function loadPending() {
  $("pendingList").innerHTML = '<div class="panel muted">読み込み中...</div>';
  try {
    const rows = await api("/rest/v1/products?select=id,name,maker,price,category,release_date,release_month,description,image_url,source_url,source_checked_at,status,submitted_by,series_name&status=eq.pending&order=id.desc");
    if (!rows.length) {
      $("pendingList").innerHTML = '<div class="panel muted">確認待ちの商品はありません。</div>';
      return;
    }
    $("pendingList").innerHTML = rows.map(p => `
      <article class="item">
        <div class="item-main">
          <h3>${escapeHTML(p.name)}</h3>
          <div class="meta">
            メーカー：${escapeHTML(p.maker || "未設定")} ・ 価格：${escapeHTML(p.price ?? "未設定")}円<br>
            カテゴリ：${escapeHTML(p.category || "未設定")} ・ 発売：${escapeHTML(p.release_date || p.release_month || "未設定")}<br>シリーズ：${escapeHTML(p.series_name || "未設定")}<br>申請者ID：${escapeHTML(p.submitted_by || "自動登録")}<br>
            出典：${p.source_url && /^https?:\/\//i.test(p.source_url) ? `<a href="${escapeHTML(p.source_url)}" target="_blank" rel="noopener noreferrer">商品ページを開く</a>` : (p.submitted_by ? "ユーザーからの登録申請" : "未設定")}
          </div>
          <p class="desc">${escapeHTML(p.description || "説明なし")}</p>
          ${p.image_url ? `<img src="${escapeHTML(p.image_url)}" alt="" loading="lazy" style="max-width:120px;border-radius:10px">` : ""}
        </div>
        <div class="item-actions actions">
          <button class="primary" data-action="publish" data-id="${p.id}">公開する</button>
          <button class="danger" data-action="reject" data-id="${p.id}">却下する</button>
        </div>
      </article>`).join("");
    $("pendingList").querySelectorAll("button[data-id]").forEach(button => {
      button.addEventListener("click", () => updateStatus(button.dataset.id, button.dataset.action));
    });
  } catch (error) {
    $("pendingList").innerHTML = '<div class="panel">商品を読み込めませんでした。</div>';
    setMessage(`読み込みエラー：${error.message}\nRLS用SQLが未設定の場合も、このエラーになります。`, true);
  }
}
async function loadAdminVariantProducts() {
  const select = $("adminVariantProduct");
  if (!select) return;
  try {
    const products = await api("/rest/v1/products?select=id,name,maker&status=eq.published&order=name.asc&limit=1000");
    select.innerHTML = '<option value="">商品を選択してください</option>' + products.map(p =>
      `<option value="${p.id}">${escapeHTML(p.name)}${p.maker ? "（" + escapeHTML(p.maker) + "）" : ""}</option>`
    ).join("");
  } catch (error) {
    select.innerHTML = '<option value="">商品を読み込めませんでした</option>';
    setMessage("商品一覧を読み込めません：" + error.message,true);
  }
}
$("adminVariantForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const productId = Number($("adminVariantProduct").value);
  const name = $("adminVariantName").value.trim();
  const imageUrl = $("adminVariantImage").value.trim() || null;
  if (!productId || !name) return setMessage("商品と種類名を入力してください。",true);
  const button = event.submitter || $("adminVariantForm").querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/rest/v1/product_variants", {
      method:"POST",
      headers:{Prefer:"return=minimal"},
      body:JSON.stringify({product_id:productId,name,image_url:imageUrl,status:"published",submitted_by:null})
    });
    $("adminVariantForm").reset();
    setMessage("カプセル種類を公開登録しました！");
    await loadPendingVariants();
  } catch (error) { setMessage("登録できませんでした：" + error.message,true); }
  finally { button.disabled = false; }
});

async function loadCommunityProducts() {
  const target = $("communityProductsList");
  if (!target) return;
  target.innerHTML = '<p class="muted">読み込み中...</p>';
  try {
    const rows = await api("/rest/v1/products?select=id,name,maker,category,created_at,submitted_by,status&status=eq.published&submitted_by=not.is.null&order=id.desc&limit=100");
    target.innerHTML = rows.length ? rows.map(p => `
      <article class="item">
        <div class="item-main"><h3>${escapeHTML(p.name)}</h3>
          <div class="meta">メーカー：${escapeHTML(p.maker || "未設定")} ・ カテゴリ：${escapeHTML(p.category || "未設定")}<br>登録者ID：${escapeHTML(p.submitted_by)}</div>
        </div>
        <div class="item-actions actions"><button class="danger" data-community-hide="${p.id}">非公開にする</button></div>
      </article>`).join("") : '<p class="muted">ユーザーが追加した公開商品はまだありません。</p>';
    target.querySelectorAll("[data-community-hide]").forEach(button => button.addEventListener("click", async () => {
      if (!confirm("この商品を図鑑から非公開にしますか？")) return;
      button.disabled = true;
      try {
        await api("/rest/v1/products?id=eq." + encodeURIComponent(button.dataset.communityHide), {
          method:"PATCH", headers:{Prefer:"return=minimal"}, body:JSON.stringify({status:"rejected"})
        });
        setMessage("商品を非公開にしました。");
        await loadCommunityProducts();
      } catch(error) { setMessage("非公開にできませんでした：" + error.message,true); button.disabled=false; }
    }));
  } catch(error) {
    target.innerHTML = '<p class="muted">商品を読み込めませんでした。</p>';
    setMessage("ユーザー追加商品の読み込みエラー：" + error.message,true);
  }
}

async function loadPendingVariants() {
  const target = $("pendingVariants");
  if (!target) return;
  target.innerHTML = '<div class="panel muted">読み込み中...</div>';
  try {
    const rows = await api("/rest/v1/product_variants?select=id,product_id,name,image_url,created_at,products(name)&status=eq.pending&order=id.desc");
    if (!rows.length) {
      target.innerHTML = '<div class="panel muted">確認待ちのカプセル種類はありません。</div>';
      return;
    }
    target.innerHTML = rows.map(v => `
      <article class="item">
        <div class="item-main">
          <h3>${escapeHTML(v.name)}</h3>
          <div class="meta">商品：${escapeHTML(v.products?.name || "商品名不明")} ・ 商品ID：${v.product_id}</div>
          ${v.image_url ? `<img src="${escapeHTML(v.image_url)}" alt="" loading="lazy" style="max-width:110px;border-radius:10px;margin-top:10px">` : ""}
        </div>
        <div class="item-actions actions">
          <button class="primary" data-variant-action="publish" data-id="${v.id}">公開する</button>
          <button class="danger" data-variant-action="reject" data-id="${v.id}">却下する</button>
        </div>
      </article>`).join("");
    target.querySelectorAll("[data-variant-action]").forEach(button => button.addEventListener("click", async () => {
      const status = button.dataset.variantAction === "publish" ? "published" : "rejected";
      if (!confirm(`「${button.closest(".item").querySelector("h3").textContent}」を${status === "published" ? "公開" : "却下"}しますか？`)) return;
      button.disabled = true;
      try {
        await api(`/rest/v1/product_variants?id=eq.${encodeURIComponent(button.dataset.id)}&status=eq.pending`, {
          method:"PATCH", headers:{Prefer:"return=minimal"}, body:JSON.stringify({status})
        });
        setMessage("カプセル種類を" + (status === "published" ? "公開" : "却下") + "しました。");
        await loadPendingVariants();
      } catch (error) { setMessage("更新エラー：" + error.message,true); button.disabled = false; }
    }));
  } catch (error) {
    target.innerHTML = '<div class="panel muted">種類を読み込めませんでした。</div>';
    setMessage("種類の読み込みエラー：" + error.message + "（先に種類管理用SQLを実行してください）",true);
  }
}
async function updateStatus(id, action) {
  const status = action === "publish" ? "published" : "rejected";
  const label = action === "publish" ? "公開" : "却下";
  if (!confirm(`この商品を「${label}」にしますか？`)) return;
  try {
    await api(`/rest/v1/products?id=eq.${encodeURIComponent(id)}&status=eq.pending`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status })
    });
    setMessage(`商品ID ${id} を${label}しました。`);
    await loadPending();
    await loadPendingVariants();
  } catch (error) {
    setMessage(`更新エラー：${error.message}`, true);
  }
}
async function enterAdminDashboard(token) {
  accessToken = token;
  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${accessToken}`}
  });
  const userData = await userResponse.json().catch(()=>({}));
  if (!userResponse.ok || userData.id !== "89f33b86-35b8-446b-a0f1-c736c81d3d4b") {
    accessToken = "";
    sessionStorage.removeItem("gachalog-admin-token");
    throw new Error("このメールアドレスは管理者として登録されていません。");
  }
  sessionStorage.setItem("gachalog-admin-token", accessToken);
  $("loginMessage").textContent = "";
  $("loginForm").classList.add("hidden");
  $("resetRequestForm").classList.add("hidden");
  $("resetPasswordForm").classList.add("hidden");
  showDashboard();
  await loadPending();
  await loadCommunityProducts();
  await loadPendingVariants();
  await loadAdminVariantProducts();
  await loadCampaigns();
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const email = $("adminEmail").value.trim();
  const password = $("adminPassword").value;
  const button = event.submitter || $("loginForm").querySelector('button[type="submit"]');
  button.disabled = true;
  $("loginMessage").textContent = "ログインしています...";
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method:"POST",
      headers:{apikey:SUPABASE_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({email,password})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.msg || data.message || data.error_description || "メールアドレスまたはパスワードが正しくありません。");
    await enterAdminDashboard(data.access_token);
  } catch(error) {
    $("loginMessage").textContent = "ログインできませんでした：" + error.message;
  } finally { button.disabled = false; }
});

$("showResetForm").addEventListener("click", () => {
  $("loginForm").classList.add("hidden");
  $("resetRequestForm").classList.remove("hidden");
  $("resetEmail").value = $("adminEmail").value.trim();
  $("loginMessage").textContent = "登録済みの管理者メールアドレスを入力してください。";
});
$("backToLogin").addEventListener("click", () => {
  $("resetRequestForm").classList.add("hidden");
  $("loginForm").classList.remove("hidden");
  $("loginMessage").textContent = "";
});
$("resetRequestForm").addEventListener("submit", async event => {
  event.preventDefault();
  const email = $("resetEmail").value.trim();
  const button = event.submitter || $("resetRequestForm").querySelector('button[type="submit"]');
  button.disabled = true;
  $("loginMessage").textContent = "再設定メールを送信しています...";
  try {
    const redirectTo = `${location.origin}${location.pathname}`;
    const response = await fetch(`${SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`, {
      method:"POST",
      headers:{apikey:SUPABASE_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({email})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.msg || data.message || "再設定メールを送信できませんでした。");
    $("loginMessage").textContent = "再設定メールを送信しました。メール内のリンクを開いてください。届かない場合は迷惑メールフォルダも確認してください。";
  } catch(error) {
    $("loginMessage").textContent = "送信できませんでした：" + error.message;
  } finally { button.disabled = false; }
});

$("resetPasswordForm").addEventListener("submit", async event => {
  event.preventDefault();
  const password = $("newAdminPassword").value;
  const confirmPassword = $("confirmAdminPassword").value;
  if (password.length < 8) {
    $("loginMessage").textContent = "新しいパスワードは8文字以上にしてください。";
    return;
  }
  if (password !== confirmPassword) {
    $("loginMessage").textContent = "確認用パスワードが一致しません。";
    return;
  }
  const button = event.submitter || $("resetPasswordForm").querySelector('button[type="submit"]');
  button.disabled = true;
  $("loginMessage").textContent = "パスワードを更新しています...";
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method:"PUT",
      headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${accessToken}`,"Content-Type":"application/json"},
      body:JSON.stringify({password})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.msg || data.message || "パスワードを更新できませんでした。");
    accessToken = "";
    sessionStorage.removeItem("gachalog-admin-token");
    history.replaceState(null, "", location.pathname);
    $("resetPasswordForm").classList.add("hidden");
    $("loginForm").classList.remove("hidden");
    $("adminPassword").value = "";
    $("loginMessage").textContent = "パスワードを変更しました。新しいパスワードでログインしてください。";
  } catch(error) {
    $("loginMessage").textContent = "更新できませんでした：" + error.message;
  } finally { button.disabled = false; }
});

$("logout").addEventListener("click", () => {
  accessToken = "";
  sessionStorage.removeItem("gachalog-admin-token");
  $("loginMessage").textContent = "ログアウトしました。";
  showLogin();
  $("loginForm").classList.remove("hidden");
});

const authHash = new URLSearchParams(location.hash.slice(1));
if (authHash.get("type") === "recovery" && authHash.get("access_token")) {
  accessToken = authHash.get("access_token");
  sessionStorage.removeItem("gachalog-admin-token");
  fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${accessToken}`}
  }).then(async response => {
    const user = await response.json().catch(()=>({}));
    if (!response.ok || user.id !== "89f33b86-35b8-446b-a0f1-c736c81d3d4b") {
      throw new Error("管理者アカウントの再設定リンクではありません。");
    }
    $("loginForm").classList.add("hidden");
    $("resetRequestForm").classList.add("hidden");
    $("resetPasswordForm").classList.remove("hidden");
    $("loginMessage").textContent = "新しいパスワードを設定してください。";
  }).catch(error => {
    accessToken = "";
    $("loginMessage").textContent = "再設定リンクを確認できませんでした：" + error.message;
  });
} else if (accessToken) {
  enterAdminDashboard(accessToken).catch(error => {
    accessToken = "";
    sessionStorage.removeItem("gachalog-admin-token");
    showLogin();
    $("loginMessage").textContent = "セッションが切れました。メールアドレスとパスワードでログインしてください。";
  });
}

async function loadCampaigns() {
  const target = $("campaignList");
  if (!target) return;
  target.innerHTML = '<p class="muted">読み込み中...</p>';
  try {
    const rows = await api("/rest/v1/ad_campaigns?select=id,title,advertiser,placement,start_at,end_at,status,click_count&order=id.desc&limit=100");
    target.innerHTML = rows.length ? rows.map(c => `
      <article class="item" style="margin-top:10px">
        <div class="item-main"><h3>${escapeHTML(c.title)}</h3>
          <div class="meta">広告主：${escapeHTML(c.advertiser)} ・ 掲載：${escapeHTML(c.placement)} ・ 状態：${escapeHTML(c.status)}<br>
          期間：${escapeHTML(new Date(c.start_at).toLocaleString("ja-JP"))} ～ ${escapeHTML(new Date(c.end_at).toLocaleString("ja-JP"))}<br>
          クリック：${Number(c.click_count)||0}回</div></div>
        <div class="item-actions actions"><button class="secondary" data-campaign-toggle="${c.id}" data-status="${c.status === "active" ? "paused" : "active"}">${c.status === "active" ? "停止する" : "再開する"}</button></div>
      </article>`).join("") : '<p class="muted">PRはまだ登録されていません。</p>';
    target.querySelectorAll("[data-campaign-toggle]").forEach(btn => btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await api("/rest/v1/ad_campaigns?id=eq."+encodeURIComponent(btn.dataset.campaignToggle), {
          method:"PATCH", headers:{Prefer:"return=minimal"}, body:JSON.stringify({status:btn.dataset.status})
        });
        await loadCampaigns();
      } catch(error) { setMessage("PR更新エラー："+error.message,true); btn.disabled=false; }
    }));
  } catch(error) {
    target.innerHTML = '<p class="muted">PR一覧を読み込めませんでした。</p>';
    setMessage("PR機能用SQLを先に実行してください："+error.message,true);
  }
}
$("campaignForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const start = new Date($("campaignStart").value);
  const end = new Date($("campaignEnd").value);
  const targetUrl = $("campaignUrl").value.trim();
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    return setMessage("掲載終了日時は開始日時より後にしてください。",true);
  }
  let parsedTargetUrl;
  try { parsedTargetUrl = new URL(targetUrl); } catch {
    return setMessage("正しいURLを入力してください。",true);
  }
  if (!["http:", "https:"].includes(parsedTargetUrl.protocol)) {
    return setMessage("リンク先はhttps://から始まるURLを入力してください。",true);
  }
  const button = event.submitter || $("campaignForm").querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/rest/v1/ad_campaigns", {method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({
      title:$("campaignTitle").value.trim(), advertiser:$("campaignAdvertiser").value.trim(),
      description:$("campaignDescription").value.trim() || null,
      image_url:$("campaignImage").value.trim() || null, target_url:targetUrl,
      placement:$("campaignPlacement").value, start_at:start.toISOString(), end_at:end.toISOString(), status:"active"
    })});
    $("campaignForm").reset();
    setMessage("PRを登録しました。掲載期間になるとアプリに表示されます。");
    await loadCampaigns();
  } catch(error) { setMessage("PR登録エラー："+error.message,true); }
  finally { button.disabled=false; }
});
