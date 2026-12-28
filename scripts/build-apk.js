/**
 * Builds the Android app with the Android SDK tools alone: no Gradle and no libraries.
 *
 *   node scripts/build-apk.js          → android/build/habit-tracker.apk, signed with your own key
 *   node scripts/build-apk.js --debug  → habit-tracker-debug.apk, with a throwaway key: only to check that it works
 *   node scripts/build-apk.js --custom → habit-tracker-custom.apk, your own key and the page with your own items
 *   node scripts/build-apk.js --test   → only the tests of the calculations, on the PC
 *
 * Needs JAVA_HOME (JDK 17 or later) and, except for --test, ANDROID_HOME with the platform and the
 * build tools below.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var spawnSync = require('child_process').spawnSync;

var PLATFORM = 'android-36';
var BUILD_TOOLS = '36.0.0';
var MIN_SDK = '34'; // Health Connect is part of Android from here on

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'android');
var OUT = path.join(APP, 'build');
var KEYSTORE = path.join(ROOT, 'personal', 'android.keystore');
var KEY_PASSWORD = path.join(ROOT, 'personal', 'android-key-password.txt');
var EXE = process.platform === 'win32' ? '.exe' : '';

function home(name) {
  if (!process.env[name]) throw new Error('Set ' + name + ' first.');
  return process.env[name];
}

function run(program, args) {
  var res = spawnSync(program, args, { stdio: 'inherit' });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(path.basename(program) + ' failed');
}

function jdk(tool, args) {
  run(path.join(home('JAVA_HOME'), 'bin', tool + EXE), args);
}

function listFiles(dir, ext) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(function (f) { return f.isFile() && f.name.endsWith(ext); })
    .map(function (f) { return path.join(f.parentPath, f.name); });
}

function freshDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** The classes with the calculations do not use Android, so any Java can run them. */
function test() {
  var classes = freshDir(path.join(OUT, 'test'));
  var pkg = path.join('io', 'github', 'habittracker');
  jdk('javac', ['--release', '17', '-Xlint:all', '-Werror', '-d', classes,
    path.join(APP, 'java', pkg, 'UsageMath.java'), path.join(APP, 'java', pkg, 'NightMath.java'), path.join(APP, 'java', pkg, 'Version.java'),
    path.join(APP, 'java', pkg, 'NextQuestion.java'), path.join(APP, 'java', pkg, 'Days.java'),
    path.join(APP, 'test', pkg, 'MathTest.java')]);
  jdk('java', ['-cp', classes, 'io.github.habittracker.MathTest']);
}

/** An update only installs over the old app when the key is the same: keep a copy of both files. */
function signingKey(debug) {
  var store = debug ? path.join(OUT, 'debug.keystore') : KEYSTORE;
  var passwordFile = debug ? path.join(OUT, 'debug-password.txt') : KEY_PASSWORD;
  if (!fs.existsSync(store)) {
    if (!debug && fs.existsSync(passwordFile)) {
      throw new Error('personal/android.keystore is missing but its password is there: put your copy of the key back. ' +
        'For a new key, move android-key-password.txt away first.');
    }
    fs.mkdirSync(path.dirname(store), { recursive: true });
    fs.writeFileSync(passwordFile, crypto.randomBytes(24).toString('hex'));
    jdk('keytool', ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass:file', passwordFile,
      '-alias', 'app', '-dname', 'CN=Habit Tracker', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '18250']);
    if (!debug) console.log('New signing key in personal/: keep a copy of it.');
  }
  return { store: store, passwordFile: passwordFile };
}

function build(debug, custom) {
  var sdk = home('ANDROID_HOME');
  var tools = path.join(sdk, 'build-tools', BUILD_TOOLS);
  var androidJar = path.join(sdk, 'platforms', PLATFORM, 'android.jar');
  freshDir(OUT);
  var file = function (name) { return path.join(OUT, name); };
  var version = require(path.join(ROOT, 'package.json')).version;

  // The page the app opens: the public one, or the one made from personal/.
  var page = custom ? path.join(ROOT, 'local_preview.html') : path.join(ROOT, 'dist', 'tracker.html');
  fs.mkdirSync(file('assets'));
  fs.copyFileSync(page, path.join(file('assets'), 'tracker.html'));

  run(path.join(tools, 'aapt2' + EXE), ['compile', '--dir', path.join(APP, 'res'), '-o', file('res.zip')]);
  run(path.join(tools, 'aapt2' + EXE), ['link', '-I', androidJar, '--manifest', path.join(APP, 'AndroidManifest.xml'),
    '-A', file('assets'), '--java', file('gen'), '--min-sdk-version', MIN_SDK, '--target-sdk-version', '36',
    // Minutes since 1970: every build counts as newer than the one before.
    '--version-code', String(Math.floor(Date.now() / 60000)), '--version-name', version,
    '-o', file('unsigned.apk'), file('res.zip')]);

  fs.mkdirSync(file('classes'));
  jdk('javac', ['--release', '17', '-Xlint:all,-options', '-Werror', '-cp', androidJar, '-d', file('classes')]
    .concat(listFiles(path.join(APP, 'java'), '.java'), listFiles(file('gen'), '.java')));
  jdk('java', ['-cp', path.join(tools, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', MIN_SDK,
    '--lib', androidJar, '--output', OUT].concat(listFiles(file('classes'), '.class')));
  jdk('jar', ['--update', '--file', file('unsigned.apk'), '--no-manifest', '-C', OUT, 'classes.dex']);

  var key = signingKey(debug);
  var apk = file('habit-tracker' + (custom ? '-custom' : '') + (debug ? '-debug' : '') + '.apk');
  run(path.join(tools, 'zipalign' + EXE), ['4', file('unsigned.apk'), apk]);
  var signer = path.join(tools, 'lib', 'apksigner.jar');
  jdk('java', ['-jar', signer, 'sign', '--ks', key.store, '--ks-pass', 'file:' + key.passwordFile, apk]);
  jdk('java', ['-jar', signer, 'verify', '--print-certs', apk]);
  console.log(path.relative(ROOT, apk));
}

test();
if (process.argv.indexOf('--test') === -1) build(process.argv.indexOf('--debug') !== -1, process.argv.indexOf('--custom') !== -1);
