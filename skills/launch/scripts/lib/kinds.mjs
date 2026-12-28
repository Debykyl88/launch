// The kinds of film a person can ask for. The agent asks; this turns the answer into a starting point.
export const KINDS = {
  launch: { about: 'presents the project to people who have never seen it', seconds: 25, spread: 5, music: 'bright' },
  teaser: { about: 'one surprising result, for a feed', seconds: 13, spread: 3, music: 'drive' },
  demo: { about: 'shows how it is used, step by step', seconds: 42, spread: 8, music: 'calm' },
  feature: { about: 'one new thing in a project people already know', seconds: 20, spread: 5, music: 'bright' },
};
