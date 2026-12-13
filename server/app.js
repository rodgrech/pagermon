var version = "1.11.14";

var debug = require('debug')('pagermon:server');
var io = require('@pm2/io').init({
    http          : true, // HTTP routes logging (default: true)
    ignore_routes : [/socket\.io/, /notFound/], // Ignore http routes with this pattern (Default: [])
    errors        : true, // Exceptions logging (default: true)
    custom_probes : true, // Auto expose JS Loop Latency and HTTP req/s as custom metrics
    network       : true, // Network monitoring at the application level
    ports         : true,  // Shows which ports your app is listening on (default: false)
    transactions  : true
});
var http = require('http');
var compression = require('compression');
var express = require('express');
var path = require('path');
var favicon = require('serve-favicon');
var logger = require('./log');
var cookieParser = require('cookie-parser');
var bodyParser = require('body-parser');
var fs = require('fs');
var session = require('express-session');
var SQLiteStore = require('connect-sqlite3')(session);
var flash    = require('connect-flash');
var whatsNew = require('./config/whats-new.json');



process.on('SIGINT', function() {
    console.log( "\nGracefully shutting down from SIGINT (Ctrl-C)" );
    process.exit(1);
});

// create config file if it does not exist, and set defaults
var conf_defaults = require('./config/default.json');
var confFile = './config/config.json';
if( ! fs.existsSync(confFile) ) {
    fs.writeFileSync( confFile, JSON.stringify(conf_defaults,null, 2) );
}
// load the config file
var nconf = require('nconf');
    nconf.file({file: confFile});
    nconf.load();

// Existing persistent configs may predate web push or have push enabled before
// VAPID keys were created. Generate a key pair once and retain it in config.
var webPushConfig = nconf.get('notifications:webPush');
if (webPushConfig && webPushConfig.enabled && (!webPushConfig.publicKey || !webPushConfig.privateKey)) {
  var vapidKeys = require('web-push').generateVAPIDKeys();
  nconf.set('notifications:webPush:publicKey', vapidKeys.publicKey);
  nconf.set('notifications:webPush:privateKey', vapidKeys.privateKey);
  nconf.save();
  logger.main.info('Generated VAPID keys for web push notifications');
}

//Load current theme
var theme = nconf.get('global:theme')
// set the theme if none found, for backwards compatibility
if (!theme) {
  nconf.set('global:theme', "default");
  nconf.save();
  var theme = nconf.get('global:theme')
}
// Midwestern was renamed to Dark Blue. Migrate existing installations without
// requiring users to edit their config before the server can start.
if (theme === 'midwestern') {
  theme = 'dark-blue';
  nconf.set('global:theme', theme);
  nconf.save();
}
// A deleted or misspelled theme must not prevent PagerMon from starting.
if (!fs.existsSync(path.join(__dirname, 'themes', theme))) {
  logger.main.warn('Configured theme "' + theme + '" was not found; using default');
  theme = 'default';
  nconf.set('global:theme', theme);
  nconf.save();
}

var dbtype = nconf.get('database:type');
// Set the database port if none found, for backwards compatibility
if (dbtype == 'pg' || dbtype == 'mysql' || dbtype == 'mssql') {
	if (!nconf.get('database:port')){
		nconf.set('database:port', 3306);
		nconf.save();
	}
}

//Enable Azure Monitoring if enabled
var azureEnable = nconf.get('monitoring:azureEnable')
var azureKey = nconf.get('monitoring:azureKey')
if (azureEnable) {
  logger.main.debug('Starting Azure Application Insights')
  const appInsights = require('applicationinsights');
  appInsights.setup(azureKey)
             .setAutoDependencyCorrelation(true)
             .setAutoCollectRequests(true)
             .setAutoCollectPerformance(true)
             .setAutoCollectExceptions(true)
             .setAutoCollectDependencies(true)
             .setAutoCollectConsole(true)
             .setUseDiskRetryCaching(true)
             .start();
}

checkForDbDriver(nconf.get('database:type'));

var dbinit = require('./db');
    dbinit.init();
var db = require('./knex/knex.js');

var passport = require('./auth/local');

// routes
var index = require('./routes/index');
var admin = require('./routes/admin');
var api = require('./routes/api');
var auth = require('./routes/auth');

var port = normalizePort(process.env.PORT || '3000');
var app = express();
    app.set('port', port);
    // view engine setup
    app.set('views', path.join(__dirname,'themes',theme, 'views'));
    app.set('view engine', 'ejs');
    app.set('trust proxy', 'loopback, linklocal, uniquelocal');



var server = http.createServer(app);
var SocketIOServer = require('socket.io').Server;
var io = new SocketIOServer(server);
    server.listen(port);
    require('./lib/systemNotifications').start();
    server.on('error', onError);
    server.on('listening', onListening);
    //Set connection timeout to prevent long running queries failing on large databases - mostly capacode refresh on MySQL
    server.on('connection', function(connection) {
      connection.setTimeout(600 * 1000);
    });
    //Lets set setMaxListeners to a decent number - not to high to allow the memory leak warking to still trigger
    io.sockets.setMaxListeners(20);
io.sockets.on('connection', function (socket) {
    socket.removeAllListeners();
    debug('client connect to normal socket');
//    socket.on('echo', function (data) {
//        io.sockets.emit('message', data);
//        console.log('message', data);
//    });
});

function selectedPwaTheme() {
  nconf.load();
  var selected = nconf.get('global:pwaIconTheme') || 'theme';
  if (selected === 'theme') selected = theme;
  if (!/^[a-zA-Z0-9_-]+$/.test(selected) || !fs.existsSync(path.join(__dirname, 'themes', selected, 'public'))) {
    selected = theme;
  }
  return selected;
}
if (typeof nconf.get('global:newUserWelcomeEnabled') === 'undefined') {
  nconf.set('global:newUserWelcomeEnabled', true);
  nconf.set('global:newUserWelcomeTitle', 'Welcome to ' + (nconf.get('global:monitorName') || 'PagerMon'));
  nconf.set('global:newUserWelcomeContent', 'This service provides supplementary situational awareness from pager and public data feeds.');
  nconf.save();
}

function selectedPwaVersion() {
  var configured = Number(nconf.get('global:pwaIconVersion')) || 1;
  try {
    var icon = path.join(__dirname, 'themes', selectedPwaTheme(), 'public', 'android-chrome-192x192.png');
    return Math.max(configured, Math.floor(fs.statSync(icon).mtimeMs));
  } catch (error) {
    return configured;
  }
}

function sendPwaAsset(filename, contentType) {
  return function (req, res, next) {
    var asset = path.join(__dirname, 'themes', selectedPwaTheme(), 'public', filename);
    if (!fs.existsSync(asset)) return next();
    res.set('Cache-Control', 'no-cache, must-revalidate');
    if (contentType) res.type(contentType);
    res.sendFile(asset);
  };
}

app.get('/pwa-icon-192.png', sendPwaAsset('android-chrome-192x192.png', 'png'));
app.get('/pwa-icon-512.png', sendPwaAsset('android-chrome-512x512.png', 'png'));
app.get('/pwa-apple-touch-icon.png', sendPwaAsset('apple-touch-icon.png', 'png'));
app.get('/pwa-favicon.ico', sendPwaAsset('favicon.ico', 'ico'));
app.get('/login-background', function (req, res) {
  nconf.load();
  var imageUrl = String(nconf.get('global:loginBackgroundUrl') || '').trim();
  if (!/^https?:\/\//i.test(imageUrl) && !/^\/(?!\/|login-background(?:\?|$))/.test(imageUrl)) {
    return res.status(404).end();
  }
  res.set('Cache-Control', 'no-cache, must-revalidate');
  res.redirect(302, imageUrl);
});
app.get('/pwa-manifest.json', function (req, res, next) {
  var manifestPath = path.join(__dirname, 'themes', selectedPwaTheme(), 'public', 'manifest.json');
  try {
    var manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    var version = selectedPwaVersion();
    manifest.icons = [
      { src: '/pwa-icon-192.png?v=' + version, sizes: '192x192', type: 'image/png' },
      { src: '/pwa-icon-512.png?v=' + version, sizes: '512x512', type: 'image/png' }
    ];
    res.set('Cache-Control', 'no-cache, must-revalidate');
    res.type('application/manifest+json').send(JSON.stringify(manifest));
  } catch (error) {
    next(error);
  }
});

app.use(function (req, res, next) {
  nconf.load();
  res.locals.pwaIconVersion = selectedPwaVersion();
  res.locals.publicBaseUrl = req.protocol + '://' + req.get('host');
  res.locals.whatsNew = whatsNew;
  res.locals.whatsNewEnabled = nconf.get('global:whatsNewEnabled') !== false;
  res.locals.newUserWelcomeEnabled = nconf.get('global:newUserWelcomeEnabled') !== false;
  res.locals.newUserWelcomeTitle = nconf.get('global:newUserWelcomeTitle') || 'Welcome to PagerMon';
  res.locals.newUserWelcomeContent = nconf.get('global:newUserWelcomeContent') || 'This service provides supplementary situational awareness from pager and public data feeds.';
  res.locals.suppressAutomaticModals = false;
  next();
});
//Admin Socket
var adminio = io.of('/adminio');
adminio.on('connection', function (socket) {
    socket.removeAllListeners();
    debug('client connect to admin socket');
//    adminio.on('echo', function (data) {
//        adminio.emit('message', data);
//        console.log('message', data);
//    });
});

app.use(favicon(path.join(__dirname,'themes',theme, 'public', 'favicon.ico')));

// set socket.io to be shared across all modules
app.use(function(req,res,next){
    req.io = io;
    next();
});

// session secret is controlled by config
var secret = nconf.get('global:sessionSecret');
// compress all responses
app.use(compression());
app.use(require("morgan")("combined", { "stream": logger.http.stream }));
app.use(bodyParser.json({
  limit: '1mb',
}));       // to support JSON-encoded bodies
app.use(bodyParser.urlencoded({     
  extended: true,
  limit: '1mb',
})); // to support URL-encoded bodies
app.use(cookieParser());

var sessSet = {
    cookie: {
        maxAge: 7 * 24 * 60 * 60 * 1000, // 1 week
        httpOnly: true,
        sameSite: 'lax',
        secure: 'auto'
    },
    store: new SQLiteStore,
    saveUninitialized: false,
    resave: false,
    secret: secret
}

if (process.env.HOSTNAME && /^(1|true|yes)$/i.test(String(process.env.USE_COOKIE_HOST || '')))
    sessSet.cookie.domain = '.'+process.env.HOSTNAME;

app.use(session(sessSet));
app.use(passport.initialize());
app.use(passport.session()); // persistent login sessions
app.use(function (req, res, next) {
  res.locals.permissions = require('./lib/permissions').forUser(req.user);
  res.locals.hasAdminAccess = require('./lib/permissions').adminAccess(req.user);
  next();
});
app.use(flash());
app.use(express.static(path.join(__dirname,'themes',theme, 'public')));
app.use('/node_modules', express.static(path.join(__dirname, 'node_modules')));
app.use(function(req, res, next) {
  res.locals.version = version;
  res.locals.loglevel = nconf.get('global:loglevel') || 'info';
  next();
});


app.use('/', index);
app.use('/admin', admin);
app.use('/post', api);
app.use('/api', api);
app.use('/auth', auth);


// catch 404 and forward to error handler
app.use(function(req, res, next) {
  var err = new Error('Not Found');
  err.status = 404;
  next(err);
});

// error handler
app.use(function(err, req, res, next) {
  var title = nconf.get('global:monitorName') || 'PagerMon';
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};
  //these 3 have to be here to stop the error handler shitting up the logs with undefined references when it receives a 500 error ... nfi why
  res.locals.login = req.isAuthenticated();
  res.locals.gaEnable = nconf.get('monitoring:gaEnable');
  res.locals.monitorName = nconf.get("global:monitorName");
  res.locals.register = nconf.get('auth:registration')

  // render the error page
  res.status(err.status || 500);
  res.render(path.join(__dirname,'themes',theme, 'views', 'global', 'error'), { title: title });
});

// Add cronjob to automatically refresh aliases
var dbtype = nconf.get('database:type')
if (dbtype == 'mysql') {
  const cronvalidate = require('cron-validator');
  // Get CRON from config
  var cronartime = nconf.get('database:aliasRefreshInterval');
  //If value is falsy (undefined, empty, null etc), set as default
  if (!cronartime){cronartime = "0 5,35 * * * *";}
  //Check value isn't garbage, if it is set to default
  if (!cronvalidate.isValidCron(cronartime,{ seconds: true })) {
    logger.main.warn('CRON: Invalid CRON configuration in config file. Defaulting to: "0 5,35 * * * *" ')
    cronartime = "0 5,35 * * * *";
  } 
  var aliasRefreshJob = require('cron').CronJob;
  new aliasRefreshJob(cronartime, function() {
    var refreshRequired = nconf.get('database:aliasRefreshRequired')
    logger.main.debug('CRON: Running Cronjob AliasRefresh')
    if (refreshRequired == 1) {
      console.time('updateMap');
      logger.main.info('CRON: Alias Refresh required, running.')
      db('messages').update('alias_id', function() {
        this.select('id')
            .from('capcodes')
            .where(db.ref('messages.address'), 'like', db.ref('capcodes.address') )
            .orderByRaw("REPLACE(address, '_', '%') DESC LIMIT 1")
      })
      .then((result) => {
          console.timeEnd('updateMap');
          nconf.set('database:aliasRefreshRequired', 0);
          nconf.save();
          logger.main.info('CRON: Alias Refresh Successful')
      })
      .catch((err) => {
        logger.main.error('CRON: Error refreshing aliases' + err); 
        console.timeEnd('updateMap'); 
      })
    } else {
      logger.main.debug('CRON: Alias Refresh not Required, Skipping.')
    }
  }, null, true);
}

//Disable all logging for tests
if(process.env.NODE_ENV === 'test') { 
  logger.main.silent = true
  logger.auth.silent = true
  logger.db.silent = true
  logger.http.silent = true
}

module.exports = app;

function normalizePort(val) {
  var port = parseInt(val, 10);

  if (isNaN(port)) {
    // named pipe
    return val;
  }

  if (port >= 0) {
    // port number
    return port;
  }

  return false;
}

function onError(error) {
  if (error.syscall !== 'listen') {
    throw error;
  }

  var bind = typeof port === 'string'
    ? 'Pipe ' + port
    : 'Port ' + port;

  // handle specific listen errors with friendly messages
  switch (error.code) {
    case 'EACCES':
      console.error(bind + ' requires elevated privileges');
      process.exit(1);
      break;
    case 'EADDRINUSE':
      console.error(bind + ' is already in use');
      process.exit(1);
      break;
    default:
      throw error;
  }
}

function checkForDbDriver(driver) {
  switch (driver) {
    /* eslint-disable import/no-extraneous-dependencies, global-require */
    case 'sqlite3': {
      try {
        require('sqlite3');
      } catch (e) {
        logger.main.error(`Selected database type is sqlite3, but npm package sqlite3 was not installed.`);
        logger.main.error(
          `Please run npm i sqlite3 to install or refer to https://www.npmjs.com/package/sqlite3 for reference`
        );
        process.exit(1);
      }
      break;
    }
    case 'mysql': {
      try {
        require('knex');
      } catch (e) {
        logger.main.error(`Selected database type is mysql, but npm package knex was not installed.`);
        logger.main.error(
          `Please run npm i knex to install or refer to https://www.npmjs.com/package/knex for reference`
        );
        process.exit(1);
      }
      break;
    }
    case 'oracledb': {
      try {
        require('oracledb');
      } catch (e) {
        logger.main.error(`Selected database type is oracledb, but npm package oracledb was not installed.`);
        logger.main.error(
          `Please run npm i oracledb to install or refer to https://www.npmjs.com/package/oracledb for reference`
        );
        process.exit(1);
      }
      break;
    }
    default: {
      logger.main.error(`No database type was specified.`);
      process.exit(1);
    }
  }
  /* eslint-enable import/no-extraneous-dependencies, global-require */
}


function onListening() {
  var addr = server.address();
  var bind = typeof addr === 'string'
    ? 'pipe ' + addr
    : 'port ' + addr.port;
    logger.main.info('Listening on ' + bind);
}
