(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PerfStorage = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DB_NAME = 'perfops_workspace_db';
  var DB_VERSION = 1;
  var LEGACY_PROFILES_KEY = 'pmt_client_profiles_v1';
  var LEGACY_HISTORY_KEY = 'pmt_analysis_history_v1';
  var FALLBACK_REPORTS_KEY = 'pmt_fallback_reports_v2';
  var MIGRATION_FLAG_KEY = 'pmt_idb_migrated_v1';

  function isQuotaError(err) {
    if (!err) return false;
    var name = String(err.name || '');
    return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014;
  }

  function createMemoryAdapter() {
    var profiles = {};
    var reports = {};
    var meta = {};
    return {
      backend: 'memory',
      getAll: function (store) {
        if (store === 'profiles') return Promise.resolve(Object.keys(profiles).map(function (k) { return profiles[k]; }));
        if (store === 'reports') return Promise.resolve(Object.keys(reports).map(function (k) { return reports[k]; }));
        return Promise.resolve(Object.keys(meta).map(function (k) { return meta[k]; }));
      },
      get: function (store, key) {
        var map = store === 'profiles' ? profiles : (store === 'reports' ? reports : meta);
        return Promise.resolve(map[key] || null);
      },
      put: function (store, val) {
        var key = store === 'profiles' ? val.name : (store === 'reports' ? val.id : val.key);
        var map = store === 'profiles' ? profiles : (store === 'reports' ? reports : meta);
        map[key] = Object.assign({}, val);
        return Promise.resolve(val);
      },
      del: function (store, key) {
        var map = store === 'profiles' ? profiles : (store === 'reports' ? reports : meta);
        delete map[key];
        return Promise.resolve();
      }
    };
  }

  function openIdbAdapter(idbFactory) {
    return new Promise(function (resolve, reject) {
      if (!idbFactory || typeof idbFactory.open !== 'function') {
        reject(new Error('IndexedDB is not supported in this browser context.'));
        return;
      }
      var req;
      try {
        req = idbFactory.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }

      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains('profiles')) {
          db.createObjectStore('profiles', { keyPath: 'name' });
        }
        if (!db.objectStoreNames.contains('reports')) {
          db.createObjectStore('reports', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };

      req.onsuccess = function (ev) {
        var db = ev.target.result;
        function txOp(storeName, mode, runner) {
          return new Promise(function (res, rej) {
            try {
              var tx = db.transaction(storeName, mode);
              var store = tx.objectStore(storeName);
              var opReq = runner(store);
              opReq.onsuccess = function () { res(opReq.result); };
              opReq.onerror = function () { rej(opReq.error || new Error('IndexedDB operation failed.')); };
              tx.onabort = function () { rej(tx.error || new Error('IndexedDB transaction aborted.')); };
            } catch (err) {
              rej(err);
            }
          });
        }
        resolve({
          backend: 'indexeddb',
          getAll: function (s) { return txOp(s, 'readonly', function (st) { return st.getAll(); }); },
          get: function (s, k) { return txOp(s, 'readonly', function (st) { return st.get(k); }); },
          put: function (s, v) { return txOp(s, 'readwrite', function (st) { return st.put(v); }); },
          del: function (s, k) { return txOp(s, 'readwrite', function (st) { return st.delete(k); }); }
        });
      };

      req.onerror = function () {
        reject(req.error || new Error('Could not open IndexedDB.'));
      };
    });
  }

  function validateBackupPayload(raw) {
    var obj = typeof raw === 'string' ? null : raw;
    if (typeof raw === 'string') {
      try {
        obj = JSON.parse(raw);
      } catch (e) {
        return { valid: false, errors: ['Invalid JSON syntax: ' + e.message], format: null, profiles: {}, reports: [] };
      }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { valid: false, errors: ['Backup JSON must be an object.'], format: null, profiles: {}, reports: [] };
    }

    // Schema v2 full workspace backup
    if (obj.schemaVersion === 2 || (obj.profiles && typeof obj.profiles === 'object' && Array.isArray(obj.reports))) {
      var cleanProfiles = {};
      var pSource = obj.profiles && typeof obj.profiles === 'object' ? obj.profiles : {};
      Object.keys(pSource).forEach(function (name) {
        if (pSource[name] && typeof pSource[name] === 'object') {
          cleanProfiles[name] = Object.assign({}, pSource[name], { name: name });
        }
      });
      var cleanReports = (Array.isArray(obj.reports) ? obj.reports : []).filter(function (r) {
        return r && typeof r === 'object' && r.id && r.title;
      });
      return {
        valid: true,
        errors: [],
        format: 'v2',
        profiles: cleanProfiles,
        reports: cleanReports
      };
    }

    // Legacy v1 profile-only backup (object keyed by client name)
    var legacyProfiles = {};
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!obj[k] || typeof obj[k] !== 'object' || Array.isArray(obj[k])) {
        return { valid: false, errors: ['Unrecognized backup structure under key "' + k + '".'], format: null, profiles: {}, reports: [] };
      }
      legacyProfiles[k] = Object.assign({}, obj[k], { name: k });
    }
    return {
      valid: true,
      errors: [],
      format: 'v1-profiles',
      profiles: legacyProfiles,
      reports: []
    };
  }

  /**
   * Create a workspace & report persistence manager with IndexedDB primary storage,
   * safe localStorage migration, and QuotaExceeded / fallback protection.
   */
  function createWorkspaceStore(options) {
    var opts = options || {};
    var idbFactory = opts.indexedDB !== undefined ? opts.indexedDB : (typeof indexedDB !== 'undefined' ? indexedDB : null);
    var ls = opts.localStorage !== undefined ? opts.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
    var adapterPromise = null;
    var initWarning = '';

    function getAdapter() {
      if (adapterPromise) return adapterPromise;
      adapterPromise = openIdbAdapter(idbFactory).catch(function (err) {
        initWarning = 'IndexedDB unavailable (' + (err && err.message ? err.message : 'restricted') + '); using safe fallback storage.';
        return createMemoryAdapter();
      });
      return adapterPromise;
    }

    function syncLegacyFallback(profilesMap, reportsArr) {
      if (!ls) return;
      try {
        if (profilesMap) ls.setItem(LEGACY_PROFILES_KEY, JSON.stringify(profilesMap));
        if (reportsArr) ls.setItem(FALLBACK_REPORTS_KEY, JSON.stringify(reportsArr.slice(0, 20)));
      } catch (e) {
        // Ignore secondary mirror errors if primary IndexedDB succeeded
      }
    }

    function formatStorageError(err, actionLabel) {
      if (isQuotaError(err)) {
        return new Error('Browser storage quota exceeded while ' + actionLabel + '. Export a JSON backup and delete old reports to free space.');
      }
      return new Error('Storage error while ' + actionLabel + ': ' + (err && err.message ? err.message : String(err)));
    }

    async function migrateFromLocalStorage() {
      var adapter = await getAdapter();
      var already = await adapter.get('meta', MIGRATION_FLAG_KEY);
      if (already && already.value === true) {
        return { migrated: false, profilesCount: 0, reportsCount: 0, backend: adapter.backend, warning: initWarning };
      }

      var profilesCount = 0;
      var reportsCount = 0;
      if (ls) {
        try {
          var rawProfiles = ls.getItem(LEGACY_PROFILES_KEY);
          if (rawProfiles) {
            var parsedProfiles = JSON.parse(rawProfiles);
            if (parsedProfiles && typeof parsedProfiles === 'object' && !Array.isArray(parsedProfiles)) {
              var pKeys = Object.keys(parsedProfiles);
              for (var i = 0; i < pKeys.length; i++) {
                var pName = pKeys[i];
                if (parsedProfiles[pName] && typeof parsedProfiles[pName] === 'object') {
                  await adapter.put('profiles', Object.assign({}, parsedProfiles[pName], {
                    name: pName,
                    updatedAt: parsedProfiles[pName].updatedAt || new Date().toISOString()
                  }));
                  profilesCount++;
                }
              }
            }
          }
        } catch (e) {
          initWarning = (initWarning ? initWarning + ' ' : '') + 'Skipped malformed legacy profiles during migration.';
        }

        try {
          var rawHistory = ls.getItem(LEGACY_HISTORY_KEY) || ls.getItem(FALLBACK_REPORTS_KEY);
          if (rawHistory) {
            var parsedHistory = JSON.parse(rawHistory);
            if (Array.isArray(parsedHistory)) {
              for (var j = 0; j < parsedHistory.length; j++) {
                var h = parsedHistory[j];
                if (!h || typeof h !== 'object') continue;
                var id = h.id || ('migrated-' + j + '-' + Date.now());
                var rep = {
                  id: id,
                  title: h.title || ((h.brand || 'Account Review') + ' — ' + (h.period || 'Snapshot')),
                  clientName: h.brand || 'Account Review',
                  period: h.period || 'Last 7 Days',
                  type: h.type || 'ad-analysis',
                  isDemo: Boolean(h.isDemo),
                  createdAt: h.timestamp || h.createdAt || new Date().toISOString(),
                  updatedAt: h.updatedAt || h.timestamp || new Date().toISOString(),
                  summary: {
                    spend: h.spend || 0,
                    revenue: h.revenue || 0,
                    conversions: h.conversions || 0,
                    cpa: h.cpa || 0,
                    roas: h.roas || 0,
                    mer: h.mer !== undefined ? h.mer : null
                  },
                  targetCpa: h.targetCpa || 0,
                  actualRevenue: h.actualRevenue || 0,
                  otherSpend: h.otherSpend || 0,
                  sources: Array.isArray(h.sources) ? h.sources : [],
                  cohortCsvText: h.cohortCsvText || ''
                };
                await adapter.put('reports', rep);
                reportsCount++;
              }
            }
          }
        } catch (e) {
          initWarning = (initWarning ? initWarning + ' ' : '') + 'Skipped malformed legacy reports during migration.';
        }
      }

      await adapter.put('meta', { key: MIGRATION_FLAG_KEY, value: true, migratedAt: new Date().toISOString() });
      return {
        migrated: profilesCount > 0 || reportsCount > 0,
        profilesCount: profilesCount,
        reportsCount: reportsCount,
        backend: adapter.backend,
        warning: initWarning
      };
    }

    async function listProfiles() {
      var adapter = await getAdapter();
      var rows = await adapter.getAll('profiles');
      var map = {};
      rows.forEach(function (r) { if (r && r.name) map[r.name] = r; });
      return map;
    }

    async function saveProfile(name, data) {
      var cleanName = String(name || '').trim();
      if (!cleanName) throw new Error('Client name is required.');
      var adapter = await getAdapter();
      var record = Object.assign({}, data, { name: cleanName, updatedAt: new Date().toISOString() });
      try {
        await adapter.put('profiles', record);
      } catch (err) {
        throw formatStorageError(err, 'saving client profile');
      }
      var all = await listProfiles();
      syncLegacyFallback(all, null);
      return record;
    }

    async function deleteProfile(name) {
      var adapter = await getAdapter();
      await adapter.del('profiles', name);
      var all = await listProfiles();
      syncLegacyFallback(all, null);
    }

    async function renameProfile(oldName, newName, options) {
      var opts = options || {};
      var cleanOld = String(oldName || '').trim();
      var cleanNew = String(newName || '').trim();
      if (!cleanOld || !cleanNew) throw new Error('Both existing and new client names are required.');
      if (cleanOld === cleanNew) throw new Error('New client name must differ from current name.');

      var adapter = await getAdapter();
      var existingOld = await adapter.get('profiles', cleanOld);
      if (!existingOld) throw new Error('Client workspace "' + cleanOld + '" not found.');
      var existingNew = await adapter.get('profiles', cleanNew);
      if (existingNew && !opts.allowOverwrite) {
        throw new Error('Client workspace "' + cleanNew + '" already exists.');
      }

      var now = new Date().toISOString();
      var renamedRecord = Object.assign({}, existingOld, { name: cleanNew, updatedAt: now });
      var reportsMigrated = 0;
      try {
        await adapter.put('profiles', renamedRecord);
        await adapter.del('profiles', cleanOld);
        var reports = await listReports();
        for (var i = 0; i < reports.length; i++) {
          if (reports[i].clientName === cleanOld) {
            await adapter.put('reports', Object.assign({}, reports[i], { clientName: cleanNew, updatedAt: now }));
            reportsMigrated++;
          }
        }
      } catch (err) {
        throw formatStorageError(err, 'renaming client workspace');
      }

      var allP = await listProfiles();
      var allR = await listReports();
      syncLegacyFallback(allP, allR);
      return { profile: renamedRecord, reportsUpdated: reportsMigrated };
    }

    async function listReports() {
      var adapter = await getAdapter();
      var rows = await adapter.getAll('reports');
      return rows.slice().sort(function (a, b) {
        return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
      });
    }

    async function getReport(id) {
      var adapter = await getAdapter();
      return adapter.get('reports', id);
    }

    async function findReportConflict(title, clientName, excludeId) {
      var cleanTitle = String(title || '').trim().toLowerCase();
      var cleanClient = String(clientName || '').trim().toLowerCase();
      if (!cleanTitle) return null;
      var reports = await listReports();
      for (var i = 0; i < reports.length; i++) {
        var r = reports[i];
        if (excludeId && r.id === excludeId) continue;
        if (String(r.title || '').trim().toLowerCase() === cleanTitle &&
            String(r.clientName || '').trim().toLowerCase() === cleanClient) {
          return r;
        }
      }
      return null;
    }

    async function saveReport(report, options) {
      var opts = options || {};
      if (!report || typeof report !== 'object') throw new Error('Invalid report payload.');
      var adapter = await getAdapter();
      var now = new Date().toISOString();
      var targetId = report.id || ('rep-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6));
      var existingById = await adapter.get('reports', targetId);
      if (existingById && !opts.allowOverwrite) {
        throw new Error('Report "' + (existingById.title || targetId) + '" already exists; confirm overwrite or save as a new copy.');
      }
      var record = Object.assign({}, report, {
        id: targetId,
        title: String(report.title || report.clientName || 'Saved Report').trim(),
        createdAt: existingById ? (existingById.createdAt || report.createdAt || now) : (report.createdAt || now),
        updatedAt: now
      });
      try {
        await adapter.put('reports', record);
      } catch (err) {
        throw formatStorageError(err, 'saving report');
      }
      var allReports = await listReports();
      syncLegacyFallback(null, allReports);
      return record;
    }

    async function renameReport(id, newTitle) {
      var clean = String(newTitle || '').trim();
      if (!clean) throw new Error('Report title cannot be empty.');
      var adapter = await getAdapter();
      var existing = await adapter.get('reports', id);
      if (!existing) throw new Error('Saved report not found.');
      var updated = Object.assign({}, existing, { title: clean, updatedAt: new Date().toISOString() });
      try {
        await adapter.put('reports', updated);
      } catch (err) {
        throw formatStorageError(err, 'renaming report');
      }
      return updated;
    }

    async function deleteReport(id) {
      var adapter = await getAdapter();
      await adapter.del('reports', id);
      var allReports = await listReports();
      syncLegacyFallback(null, allReports);
    }

    async function exportBackupJson() {
      var profiles = await listProfiles();
      var reports = await listReports();
      var adapter = await getAdapter();
      return {
        schemaVersion: 2,
        app: 'PerfOps Toolkit',
        storageBackend: adapter.backend,
        exportedAt: new Date().toISOString(),
        profiles: profiles,
        reports: reports
      };
    }

    async function importBackupJson(rawJson, mode) {
      var check = validateBackupPayload(rawJson);
      if (!check.valid) {
        throw new Error(check.errors.join(' '));
      }
      var adapter = await getAdapter();
      if (mode === 'replace') {
        var existingProfiles = await listProfiles();
        for (var pk in existingProfiles) {
          if (Object.prototype.hasOwnProperty.call(existingProfiles, pk)) {
            await adapter.del('profiles', pk);
          }
        }
        var existingReports = await listReports();
        for (var ri = 0; ri < existingReports.length; ri++) {
          await adapter.del('reports', existingReports[ri].id);
        }
      }

      var pCount = 0;
      var rCount = 0;
      var skippedReports = 0;
      try {
        var existingProfilesNow = await listProfiles();
        var existingReportsNow = await listReports();
        var existingReportMap = {};
        existingReportsNow.forEach(function (er) { existingReportMap[er.id] = er; });

        var pNames = Object.keys(check.profiles);
        for (var i = 0; i < pNames.length; i++) {
          var pn = pNames[i];
          if (mode === 'merge-safe' && existingProfilesNow[pn]) {
            continue;
          }
          await adapter.put('profiles', check.profiles[pn]);
          pCount++;
        }
        for (var j = 0; j < check.reports.length; j++) {
          var incoming = Object.assign({}, check.reports[j]);
          var collide = existingReportMap[incoming.id];
          if (mode !== 'replace' && mode !== 'merge-overwrite' && collide) {
            if (String(collide.updatedAt || '') === String(incoming.updatedAt || '') &&
                String(collide.title || '') === String(incoming.title || '')) {
              skippedReports++;
              continue;
            }
            incoming.id = incoming.id + '-restored-' + Date.now() + '-' + j;
            incoming.title = incoming.title + ' (Restored Copy)';
          }
          await adapter.put('reports', incoming);
          rCount++;
        }
      } catch (err) {
        throw formatStorageError(err, 'restoring workspace backup');
      }

      var allP = await listProfiles();
      var allR = await listReports();
      syncLegacyFallback(allP, allR);

      return {
        format: check.format,
        importedProfiles: pCount,
        importedReports: rCount,
        skippedReports: skippedReports
      };
    }

    async function getStatus() {
      var adapter = await getAdapter();
      return { backend: adapter.backend, warning: initWarning };
    }

    return {
      migrateFromLocalStorage: migrateFromLocalStorage,
      getStatus: getStatus,
      listProfiles: listProfiles,
      saveProfile: saveProfile,
      renameProfile: renameProfile,
      deleteProfile: deleteProfile,
      listReports: listReports,
      getReport: getReport,
      findReportConflict: findReportConflict,
      saveReport: saveReport,
      renameReport: renameReport,
      deleteReport: deleteReport,
      exportBackupJson: exportBackupJson,
      importBackupJson: importBackupJson
    };
  }

  function filterReports(reports, criteria) {
    var list = Array.isArray(reports) ? reports : [];
    var c = criteria || {};
    var q = String(c.query || '').trim().toLowerCase();
    var client = String(c.clientName || '').trim();
    var type = String(c.type || '').trim();
    var dateFrom = String(c.dateFrom || '').trim();
    var dateTo = String(c.dateTo || '').trim();
    var preset = String(c.datePreset || '').trim();

    var nowMs = c.nowMs || Date.now();
    var cutoffIso = '';
    if (preset === 'today') {
      cutoffIso = new Date(nowMs).toISOString().slice(0, 10);
    } else if (preset === '7d') {
      cutoffIso = new Date(nowMs - 6 * 86400000).toISOString().slice(0, 10);
    } else if (preset === '30d') {
      cutoffIso = new Date(nowMs - 29 * 86400000).toISOString().slice(0, 10);
    }

    return list.filter(function (r) {
      if (client && client !== 'all' && String(r.clientName || '') !== client) return false;
      if (type && type !== 'all' && String(r.type || '') !== type) return false;

      var dayStr = String(r.updatedAt || r.createdAt || '').slice(0, 10);
      if (cutoffIso && (!dayStr || dayStr < cutoffIso)) return false;
      if (dateFrom && (!dayStr || dayStr < dateFrom)) return false;
      if (dateTo && (!dayStr || dayStr > dateTo)) return false;

      if (q) {
        var hay = [r.title, r.clientName, r.period, r.type].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  return {
    DB_NAME: DB_NAME,
    validateBackupPayload: validateBackupPayload,
    filterReports: filterReports,
    createWorkspaceStore: createWorkspaceStore
  };
});
