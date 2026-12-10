import type { RowStatus } from '../services/brdService'
import { previewRelativePath } from '../utils/fileName'
import type { QueueRow } from './RunQueueTable'
import './FolderTree.css'

type FolderTreeProps = {
  rows: QueueRow[]
  outputDir: string
}

type FileNode = {
  path: string
  status: RowStatus
}

type ProjectNode = {
  name: string
  files: FileNode[]
}

type ClientNode = {
  name: string
  projects: ProjectNode[]
}

function buildTree(rows: QueueRow[], outputDir: string): ClientNode[] {
  const clients = new Map<string, Map<string, FileNode[]>>()

  for (const row of rows) {
    if (!clients.has(row.client)) clients.set(row.client, new Map())
    const projects = clients.get(row.client)!
    if (!projects.has(row.project)) projects.set(row.project, [])
    projects.get(row.project)!.push({
      path: previewRelativePath(
        outputDir,
        row.client,
        row.project,
        row.id,
        row.name,
      ),
      status: row.status,
    })
  }

  return [...clients.entries()].map(([name, projects]) => ({
    name,
    projects: [...projects.entries()].map(([projectName, files]) => ({
      name: projectName,
      files,
    })),
  }))
}

function statusLabel(status: RowStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

export function FolderTree({ rows, outputDir }: FolderTreeProps) {
  if (rows.length === 0) {
    return (
      <div className="folder-empty" role="status">
        Select at least one client to preview the download folder tree.
      </div>
    )
  }

  const tree = buildTree(rows, outputDir)
  const root = outputDir.trim() || './downloads'

  return (
    <div className="folder-tree" aria-label="Folder preview">
      <div className="folder-tree__root mono">{root}/</div>
      <ul>
        {tree.map((client) => (
          <li key={client.name}>
            <div className="folder-tree__dir">{client.name}/</div>
            <ul>
              {client.projects.map((project) => (
                <li key={`${client.name}-${project.name}`}>
                  <div className="folder-tree__dir">{project.name}/</div>
                  <ul>
                    {project.files.map((file) => {
                      const fileName = file.path.split(/[/\\]/).pop() ?? file.path
                      return (
                        <li key={file.path} className="folder-tree__file">
                          <span
                            className={`folder-tree__dot folder-tree__dot--${file.status}`}
                            title={statusLabel(file.status)}
                            aria-label={statusLabel(file.status)}
                          />
                          <span className="mono">{fileName}</span>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}
