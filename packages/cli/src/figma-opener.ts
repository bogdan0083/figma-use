import { spawn } from 'child_process'
import { platform } from 'os'

/**
 * Open a Figma design URL in the Figma Desktop app (not the system browser).
 * v1 supports macOS only (`open -a Figma`).
 */
export async function openUrlInFigmaDesktop(url: string): Promise<void> {
  if (platform() !== 'darwin') {
    throw new Error(
      'Opening closed Figma files is only supported on macOS in this version.\n' +
        'Open the file manually in Figma Desktop, then run: figma-use file select <key>'
    )
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn('open', ['-a', 'Figma', url], {
      stdio: 'ignore'
    })

    child.on('error', (error) => {
      reject(new Error(`Failed to open Figma Desktop: ${error.message}`))
    })

    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Failed to open Figma Desktop (exit ${code ?? 'unknown'})`))
    })
  })
}
