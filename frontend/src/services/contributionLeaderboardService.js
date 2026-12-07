import pb from '@/lib/pocketbase'

const path = '/api/fangji/contribution-leaderboard'

export function getContributionLeaderboard(page, signal) {
  return pb.send(path, { query: { page }, signal, requestKey: null })
}

export function getContributionVisibility(signal) {
  return pb.send(`${path}/visibility`, { signal, requestKey: null })
}

export function updateContributionVisibility(visibility) {
  return pb.send(`${path}/visibility`, {
    method: 'PATCH',
    body: { visibility },
    requestKey: null
  })
}
