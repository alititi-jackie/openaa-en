import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const revision = 'dd3c46cc01e5926abb6b4d2e6a862461d0045594';
const files = ["navigation.css","controls.css","content.css","feedback.css","toast.js","floating-navigation.css","floating-navigation.js","progress.css","progress.js","progress-reading.css","progress-reading.js","subnav.css","install.css","scripts/install.js","scripts/actions.js","themes/theme.css","themes/theme.js","themes/config.json","tokens.css","layout.css","header.css","footer.css","sites.json","icons/grid.svg","icons/share.svg","assets/brand/logo.png","assets/brand/logo.webp","assets/brand/favicon.ico","assets/brand/favicon/favicon-16x16.png","assets/brand/favicon/favicon-32x32.png","assets/brand/favicon/apple-touch-icon.png","assets/brand/favicon/android-chrome-192x192.png","assets/brand/favicon/android-chrome-512x512.png","assets/brand/favicon/favicon.ico"];
for (const path of files) {
  const dest = path.startsWith('assets/brand/') ? 'public/'+path.slice('assets/brand/'.length) : 'public/openaa-ui/'+path;
  const response = await fetch('https://raw.githubusercontent.com/alititi-jackie/openaa-ui/'+revision+'/'+path);
  if (!response.ok) throw new Error('OpenAA UI sync failed: '+path+' '+response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error('Empty OpenAA UI asset: '+path);
  const target = resolve(root,dest);
  await mkdir(dirname(target),{recursive:true});
  await writeFile(target,bytes);
  if (path === 'sites.json') {
    const config = resolve(root,'src/config/openaa-sites.json');
    await mkdir(dirname(config),{recursive:true});
    await writeFile(config,bytes);
  }
  if (path === 'themes/config.json') {
    // theme.js reads window.OpenAAThemeConfig; wrap the synced JSON as JS.
    const wrapped = 'window.OpenAAThemeConfig=' + JSON.stringify(JSON.parse(bytes.toString('utf8'))) + ';';
    await writeFile(resolve(root,'public/openaa-ui/config.js'), wrapped);
  }
}
console.log('OpenAA UI synced:',revision);
