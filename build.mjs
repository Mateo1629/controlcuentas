import {copyFile, mkdir, writeFile} from 'node:fs/promises';

const context = process.env.CONTEXT;
const production = context === 'production';
if (!production && !['deploy-preview', 'branch-deploy', 'dev'].includes(context)) {
  throw new Error('No se pudo identificar el entorno de Netlify.');
}
const deployId = process.env.DEPLOY_ID || (context === 'dev' ? 'local' : '');
if (!production && !/^[a-z0-9-]{1,70}$/i.test(deployId)) {
  throw new Error('No se pudo separar el almacenamiento de la vista previa.');
}
const prefix = production ? 'cdm-' : 'prueba-' + deployId + '-cdm-';
await writeFile('netlify/lib/entorno.mjs', 'export const prefijo = ' + JSON.stringify(prefix) + ';\n');
const files = ['index.html', '1.html', 'icon.png', 'manifest.json', 'sw.js', 'v4.css', 'v4.js'];
await mkdir('public', {recursive:true});
await Promise.all(files.map(name => copyFile(name, 'public/' + name)));
