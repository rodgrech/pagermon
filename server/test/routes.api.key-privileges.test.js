process.env.NODE_ENV = 'test';

const chai = require('chai');
const chaiHttp = require('chai-http');
const nconf = require('nconf');
const server = require('../app');
const db = require('../knex/knex.js');

chai.use(chaiHttp);

describe('API key administrator access', () => {
    let originalKeys;

    before(() => {
        nconf.file({ file: './config/config.json' });
        nconf.load();
        originalKeys = nconf.get('auth:keys');
        return db.migrate.latest().then(() => db.seed.run());
    });

    after(() => {
        nconf.set('auth:keys', originalKeys);
        nconf.save();
        return db.migrate.rollback();
    });

    it('denies an ingest-only key access to administrator routes', done => {
        nconf.set('auth:keys', [{name: 'decoder', key: 'decoder-test-key'}]);
        nconf.save();
        chai.request(server).get('/api/user').set('apikey', 'decoder-test-key').end((err, res) => {
            chai.expect(err).to.be.null;
            chai.expect(res).to.have.status(403);
            done();
        });
    });

    it('allows an explicitly privileged key on administrator routes', done => {
        nconf.set('auth:keys', [{name: 'maintenance', key: 'maintenance-test-key', adminAccess: true}]);
        nconf.save();
        chai.request(server).get('/api/user').set('apikey', 'maintenance-test-key').end((err, res) => {
            chai.expect(err).to.be.null;
            chai.expect(res).to.have.status(200);
            done();
        });
    });
});
