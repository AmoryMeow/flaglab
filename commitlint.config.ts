export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      ['feat', 'fix', 'perf', 'refactor', 'test', 'docs', 'build', 'ci', 'chore', 'revert'],
    ],
    'scope-enum': [
      2,
      'always',
      [
        'server',
        'admin',
        'sdk-js',
        'rules',
        'stats',
        'ui',
        'contracts',
        'cli',
        'simulator',
        'demo',
        'docs',
        'ci',
        'deps',
      ],
    ],
  },
};
