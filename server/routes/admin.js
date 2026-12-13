var express = require('express');
var bodyParser = require('body-parser');
var router = express.Router();
var bcrypt = require('bcryptjs');
var fs = require('fs');
var logger = require('../log');
var util = require('util');
var passport = require('../auth/local'); // pass passport for configuration
const authHelper = require('../middleware/authhelper')

router.use(function (req, res, next) {
    res.locals.login = req.isAuthenticated();
    res.locals.user = req.user;
    res.locals.monitorName = nconf.get("global:monitorName");
    next();
});

var nconf = require('nconf');
var confFile = './config/config.json';
var conf_backup = './config/backup.json';
var defaultConfig = require('../config/default.json');
var integrationDefaults = defaultConfig.integrations;
var supportedThemes = ['default', 'dark-blue', 'bushfire'];

function installedSupportedThemes() {
    return supportedThemes.filter(function (theme) {
        var themePath = './themes/' + theme;
        try { return fs.statSync(themePath).isDirectory(); }
        catch (error) { return false; }
    });
}

nconf.file({ file: confFile });
nconf.load();

router.use(bodyParser.json());       // to support JSON-encoded bodies
router.use(bodyParser.urlencoded({     // to support URL-encoded bodies
    extended: true
}));

router.route('/settingsData')
    .get(authHelper.isAdmin, function (req, res, next) {
        nconf.load();
        let settings = nconf.get();
        settings.global = Object.assign({}, defaultConfig.global, settings.global || {});
        settings.integrations = Object.assign({}, integrationDefaults, settings.integrations || {});
        Object.keys(integrationDefaults).forEach(function (name) {
            settings.integrations[name] = Object.assign({}, integrationDefaults[name], settings.integrations[name] || {});
        });
        settings.notifications = Object.assign({}, defaultConfig.notifications, settings.notifications || {});
        settings.notifications.webPush = Object.assign({}, defaultConfig.notifications.webPush, settings.notifications.webPush || {});
        settings.notifications.systemMessages = Object.assign({}, defaultConfig.notifications.systemMessages, settings.notifications.systemMessages || {});
        settings.auth = Object.assign({}, defaultConfig.auth, settings.auth || {});
        var permissionModel = require('../lib/permissions');
        settings.auth.rolePermissions = settings.auth.rolePermissions || {};
        ['superuser', 'user'].forEach(function (role) {
            settings.auth.rolePermissions[role] = Object.assign({}, permissionModel.defaults[role], settings.auth.rolePermissions[role] || {});
        });
        settings.monitoring = Object.assign({}, defaultConfig.monitoring, settings.monitoring || {});
        settings.monitoring.receiverMonitoring = Object.assign({}, defaultConfig.monitoring.receiverMonitoring, settings.monitoring.receiverMonitoring || {});
        if (!Array.isArray(settings.monitoring.receiverMonitoring.remotes)) settings.monitoring.receiverMonitoring.remotes = [];
        // logger.main.debug(util.format('Config:\n\n%o',settings));
        let plugins = [];
        fs.readdirSync('./plugins').forEach(file => {
            if (file.endsWith('.json')) {
                let pConf = require(`../plugins/${file}`);
                if (!pConf.disable)
                    plugins.push(pConf);
            }
        });
        let themes = installedSupportedThemes();
        // logger.main.debug(util.format('Plugin Config:\n\n%o',plugins));
        let data = { "settings": settings, "plugins": plugins, "themes": themes, "pwaIconThemes": themes, "permissionDefinitions": permissionModel.definitions, "canManageSystem": permissionModel.has(req.user, 'manageSystem') }
        res.json(data);
    })
    .post(authHelper.isAdmin, function (req, res, next) {
        nconf.load();
        if (req.body) {
            var currentConfig = nconf.get();
            var currentTheme = (currentConfig.global && currentConfig.global.theme) || 'default';
            var requestedTheme = (req.body.global && req.body.global.theme) || 'default';
            var requestedThemePath = './themes/' + requestedTheme;
            var currentPwaIconTheme = (currentConfig.global && currentConfig.global.pwaIconTheme) || 'theme';
            var requestedPwaIconTheme = (req.body.global && req.body.global.pwaIconTheme) || 'theme';

            if (supportedThemes.indexOf(requestedTheme) === -1 || !fs.existsSync(requestedThemePath)) {
                return res.status(400).send({ error: 'Selected theme is not installed.' });
            }
            if (requestedPwaIconTheme !== 'theme' &&
                (supportedThemes.indexOf(requestedPwaIconTheme) === -1 || !fs.existsSync('./themes/' + requestedPwaIconTheme))) {
                return res.status(400).send({ error: 'Selected PWA icon set is not installed.' });
            }

            // Ordinary administrators may save other settings, but cannot enable
            // or disable system messages by changing the request payload.
            req.body.notifications = req.body.notifications || {};
            if (!req.user || req.user.role !== 'system_admin') {
                req.body.notifications.systemMessages = (currentConfig.notifications && currentConfig.notifications.systemMessages) || {enabled: false};
            } else {
                req.body.notifications.systemMessages = {enabled: req.body.notifications.systemMessages && req.body.notifications.systemMessages.enabled === true};
            }

            // Only a System Admin can grant an API key administrator access.
            req.body.auth = req.body.auth || {};
            var existingKeys = (currentConfig.auth && currentConfig.auth.keys) || [];
            req.body.auth.keys = (Array.isArray(req.body.auth.keys) ? req.body.auth.keys : []).map(function (key) {
                var existing = existingKeys.find(function (item) { return item.key === key.key; });
                key.adminAccess = req.user && req.user.role === 'system_admin'
                    ? key.adminAccess === true
                    : !!(existing && existing.adminAccess === true);
                return key;
            });

            var pwaIconChanged = currentPwaIconTheme !== requestedPwaIconTheme;
            if (pwaIconChanged) req.body.global.pwaIconVersion = Date.now();

            fs.writeFileSync(conf_backup, JSON.stringify(currentConfig, null, 2));
            fs.writeFileSync(confFile, JSON.stringify(req.body, null, 2));
            nconf.load();
            res.status(200).send({
                status: 'ok',
                restartRequired: currentTheme !== requestedTheme,
                theme: requestedTheme,
                pwaIconChanged: pwaIconChanged
            });
        } else {
            res.status(400).send({ error: 'request body empty' });
        }
    });

router.post('/restart', authHelper.isAdmin, function (req, res) {
    if (!/^(1|true|yes)$/i.test(String(process.env.PAGERMON_ALLOW_WEB_RESTART || ''))) {
        return res.status(403).send({ error: 'Web restart is disabled by the server administrator.' });
    }
    res.status(202).send({ status: 'restarting' });
    // Exit non-zero so systemd units using Restart=on-failure also honour a
    // restart requested from the web interface. Docker restart policies do too.
    setTimeout(function () { process.exit(75); }, 750);
});

router.get('*', authHelper.isAdminGUI, function (req, res, next) {
    var model = require('../lib/permissions');
    if (/^\/settings/.test(req.path) && !model.has(req.user, 'manageSettings')) return res.status(403).send('Permission denied');
    if (/^\/aliases/.test(req.path) && !model.has(req.user, 'manageAliases')) return res.status(403).send('Permission denied');
    if (/^\/users/.test(req.path) && !model.has(req.user, 'manageUsers') && !model.has(req.user, 'approveUsers')) return res.status(403).send('Permission denied');
    res.render('admin', { pageTitle: 'Admin' });
});

module.exports = router;
