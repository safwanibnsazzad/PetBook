import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'php-backend/**/*', 'node_modules/**/*', 'src/**/*', '*.ts'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
