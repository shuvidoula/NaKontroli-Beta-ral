import { watch } from 'node:fs'
import { resolve } from 'node:path'
import { build } from './build.mjs'
import { serve } from './preview.mjs'

const options = { dev: true, outDir: '.dev' }
await build(options)
serve(options.outDir, 5173)
let timer
let pending = Promise.resolve()
function rebuild() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    pending = pending.then(() => build(options))
      .then(() => console.log('Зібрано. Онови сторінку у браузері.'))
      .catch(error => console.error(error.message))
  }, 120)
}
for (const item of ['src', 'public', 'index.html']) {
  watch(resolve(import.meta.dirname, '..', item), { recursive: item !== 'index.html' }, rebuild)
}
