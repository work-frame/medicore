// Loaded before every test file (see "test" in package.json). Points the whole test
// run at medicore_test, so tests never touch the development database you demo from.
// Values already in the environment win over .env, so these take precedence.

process.env.NODE_ENV = 'test';
process.env.DB_NAME = 'medicore_test';
