import pb from '@/lib/pocketbase'

function projectPath(projectId) {
  return `/api/fangji/projects/${encodeURIComponent(projectId)}`
}

export function locateCsvPage(projectId, body, signal) {
  return pb.send(`${projectPath(projectId)}/source-regions/locate`, {
    method: 'POST',
    body,
    signal,
    requestKey: null
  })
}

export function listSourceFeedback(projectId, offset, limit, signal) {
  return pb.send(`${projectPath(projectId)}/source-feedback`, {
    query: { offset, limit },
    signal,
    requestKey: null
  })
}

export function reviewSourceFeedback(projectId, id, decision, signal) {
  return pb.send(`${projectPath(projectId)}/source-feedback/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: { decision },
    signal,
    requestKey: null
  })
}
