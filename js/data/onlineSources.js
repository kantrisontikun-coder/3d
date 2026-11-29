export const PHOSHCO_SOURCES = {
  ww: {
    id: 'ww',
    label: 'WuWa',
    fullName: 'Wuthering Waves',
    owner: 'Phoshco',
    repo: 'ww',
    branch: 'main',
    manifests: ['wuwa.json', 'skins.json'],
    prefixStrip: 'ww/',
  },
  hsr: {
    id: 'hsr',
    label: 'HSR',
    fullName: 'Honkai: Star Rail',
    owner: 'Phoshco',
    repo: 'hsr',
    branch: 'main',
    manifests: ['hsr.json', 'skins.json'],
    prefixStrip: 'hsr/',
  },
  gi: {
    id: 'gi',
    label: 'Genshin',
    fullName: 'Genshin Impact',
    owner: 'Phoshco',
    repo: 'gi',
    branch: 'main',
    manifests: ['genshin.json', 'skins.json'],
    prefixStrip: 'gi/',
  },
  zzz: {
    id: 'zzz',
    label: 'ZZZ',
    fullName: 'Zenless Zone Zero',
    owner: 'Phoshco',
    repo: 'zzz',
    branch: 'main',
    manifests: ['zzz.json', 'skins.json'],
    prefixStrip: 'zzz/',
  },
};

export function encodePathSegments(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.')
    .map((seg) => {
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch {
        return encodeURIComponent(seg);
      }
    })
    .join('/');
}

export function buildRawGitHubUrl(owner, repo, branch, relPath) {
  const encodedPath = encodePathSegments(relPath);
  return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch || 'main')}/${encodedPath}`;
}

export function parseGitHubRepoInput(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  // Accept "https://github.com/owner/repo(/tree/branch)" or "owner/repo"
  const urlMatch = raw.match(/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^/\s#?]+))?(?:[/?#].*)?$/i);
  if (urlMatch) {
    return {
      owner: urlMatch[1],
      repo: urlMatch[2].replace(/\.git$/i, ''),
      branch: urlMatch[3] || null,
    };
  }

  const slugMatch = raw.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/);
  if (slugMatch) {
    return {
      owner: slugMatch[1],
      repo: slugMatch[2].replace(/\.git$/i, ''),
      branch: null,
    };
  }

  return null;
}
