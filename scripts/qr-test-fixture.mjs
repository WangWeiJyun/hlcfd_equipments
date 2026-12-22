import { createHash, randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { pilotSource } from './deploy-pilot.mjs';
import { FEM } from './model.mjs';

export const simulatedDeployment = 'AKfycbSIMULATED_QR_0123456789ABCDE';
export const simulatedExec = 'https://script.google.com/macros/s/' + simulatedDeployment + '/exec';

export function qrTestFixture(dashboard = {}) {
  const data = FEM.empty();
  FEM.seed(data, new Date().toISOString(), randomUUID);
  const files = pilotSource();
  const cache = new Map();
  const properties = new Map();
  const mail = [];
  let elapsed = 0;
  class TestDate extends Date {
    static now() { return Date.now() + elapsed; }
  }
  const api = runInNewContext(files['Session.js'] + '\n' + files['Code.js'] + `
    config_ = () => ({ environment: 'DEV' });
    lock_ = fn => fn();
    read_ = () => data;
    runtime_ = config => ({ environment: config.environment, read: read_, lock: lock_, id: Utilities.getUuid,
      write: (_before, next) => Object.assign(data, next) });
    api
  `, {
    console, Date: TestDate, data, FEM,
    ScriptApp: { getService: () => ({ getUrl: () => simulatedExec }) },
    CacheService: { getScriptCache: () => ({
      put: (key, value) => cache.set(key, value), get: key => cache.get(key) ?? null, remove: key => cache.delete(key)
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key) ?? null, getProperties: () => Object.fromEntries(properties),
      setProperty: (key, value) => properties.set(key, value), deleteProperty: key => properties.delete(key)
    }) },
    Utilities: {
      getUuid: randomUUID, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_algorithm, value) => [...createHash('sha256').update(value).digest()]
    },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: entry => mail.push(entry) },
    createFEMApp_: () => ({
      dispatch: (_runtime, identity) => ({ ...dashboard, user: FEM.authorize(data, identity, FEM.roles) })
    })
  });
  const login = email => {
    api('loginSend', { email });
    const code = mail.at(-1).body.match(/\d{6}/)[0];
    return api('loginVerify', { email, code }).value;
  };
  return { api, data, login, mail, advance: ms => { elapsed += ms; } };
}
