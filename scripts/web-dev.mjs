import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import net from 'node:net'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API_PORT = Number(process.env.WEB_API_PORT ?? 8787)

function run(command, args, name) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: true,
    env: process.env,
  })
  child.on('exit', (code, signal) => {
    if (signal) {
      console.log(`[${name}] exited signal ${signal}`)
      return
    }
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`)
      process.exitCode = code
    }
  })
  return child
}

function waitForPort(port, timeoutMs = 20_000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const socket = net.connect({ port, host: '127.0.0.1' }, () => {
        socket.end()
        resolve(undefined)
      })
      socket.on('error', () => {
        socket.destroy()
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`API did not listen on :${port} within ${timeoutMs}ms`))
          return
        }
        setTimeout(tryConnect, 200)
      })
    }
    tryConnect()
  })
}

console.log('Starting Web API (Playwright login bridge) + Vite UI…\n')

const api = run('npx', ['tsx', 'src/api/server.ts'], 'api')

await waitForPort(API_PORT)
console.log(`API ready on http://localhost:${API_PORT}\n`)

const ui = run('npm', ['--prefix', 'web', 'run', 'dev'], 'ui')

function shutdown() {
  api.kill('SIGTERM')
  ui.kill('SIGTERM')
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
