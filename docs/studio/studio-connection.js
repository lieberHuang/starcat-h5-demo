export const hosted = location.origin === 'https://lieberhuang.github.io';
const backend = 'https://101.132.38.176/starcat-web/';
const sessionKey = 'starcat.hostedStudioSession';
let activeSession = hosted ? sessionStorage.getItem(sessionKey) || '' : '';
let loginDialog;

function showLogin() {
  if (loginDialog) return;
  loginDialog = document.createElement('dialog');
  loginDialog.className = 'studio-login';
  loginDialog.setAttribute('aria-labelledby','studio-login-title');
  loginDialog.innerHTML = `
    <form>
      <h2 id="studio-login-title">登录章节工作台</h2>
      <p>使用原有工作台账号和密码。</p>
      <label>账号<input name="username" autocomplete="username" required></label>
      <label>密码<input name="password" type="password" autocomplete="current-password" required></label>
      <p role="status"></p>
      <button type="submit" class="primary">登录</button>
    </form>`;
  const form = loginDialog.querySelector('form');
  const status = form.querySelector('[role=status]');
  const submit = form.querySelector('button');
  form.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = '正在登录…';
    try {
      const {username,password} = Object.fromEntries(new FormData(form));
      const bytes = new TextEncoder().encode(username+':'+password);
      const authorization = 'Basic '+btoa(Array.from(bytes,byte => String.fromCharCode(byte)).join(''));
      const response = await fetch(backend+'api/web-session',{
        headers:{Authorization:authorization},credentials:'omit',cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(15000)
      });
      if (response.status === 401) throw new Error('账号或密码不正确。');
      if (!response.ok) throw new Error('登录服务暂不可用，请稍后重试。');
      const {session} = await response.json();
      if (!/^[a-f0-9]{64}$/.test(session || '')) throw new Error('登录服务没有返回有效会话。');
      sessionStorage.setItem(sessionKey,session);
      form.reset();
      location.reload();
    } catch (error) {
      status.textContent = error instanceof TypeError || error.name === 'TimeoutError' ? '无法连接章节后台，请检查网络后重试。' : error.message;
      submit.disabled = false;
    }
  };
  loginDialog.addEventListener('cancel',event => event.preventDefault());
  document.body.append(loginDialog);
  loginDialog.showModal();
}

export function studioFetch(route,options) {
  if (!hosted) return fetch(route,options);
  if (!activeSession) {
    showLogin();
    return Promise.reject(new Error('请登录章节工作台。'));
  }
  const headers = new Headers(options?.headers);
  headers.set('X-Starcat-Session',activeSession);
  return fetch(new URL(route,backend),{...options,headers,credentials:'omit',cache:'no-store',redirect:'error'})
    .then(response => {
      if (response.status === 401) {
        activeSession = '';
        sessionStorage.removeItem(sessionKey);
        showLogin();
      }
      return response;
    });
}

export function addStudioLogout(container) {
  if (!hosted) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'studio-logout';
  button.textContent = '退出';
  button.onclick = async () => {
    button.disabled = true;
    try { await studioFetch('./api/web-logout',{method:'POST',signal:AbortSignal.timeout(5000)}); } catch {}
    sessionStorage.removeItem(sessionKey);
    location.reload();
  };
  container.append(button);
}

export const generationPage = hosted ? './generate.html' : './generate';

export function setStudioImage(image,route,download) {
  if (!hosted) {
    image.src = route;
    if (download) download.href = image.src;
    return;
  }
  if (download) download.hidden = true;
  studioFetch(route).then(async response => {
    if (!response.ok) throw new Error('图片不可用。');
    const url = URL.createObjectURL(await response.blob());
    image.src = url;
    if (download) {
      download.href = url;
      download.hidden = false;
    }
    const observer = new MutationObserver(() => {
      if (!image.isConnected) {
        URL.revokeObjectURL(url);
        observer.disconnect();
      }
    });
    if (image.isConnected) observer.observe(document.body,{childList:true,subtree:true});
    else URL.revokeObjectURL(url);
  }).catch(() => image.dispatchEvent(new Event('error')));
}
