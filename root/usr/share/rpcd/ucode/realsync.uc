// SPDX-License-Identifier: MIT
//
// rpcd/ucode backend for luci-app-realsync.
//
// The long-running scheduler and rsync worker live in
// /usr/sbin/realsync-worker.  This module only reads their runtime state and
// exposes a few small control operations to the LuCI JavaScript frontend.

'use strict';

import { readfile, open, popen } from 'fs';
import { cursor } from 'uci';

const STATE_DIR = '/var/run/realsync';
const LOG_FILE = '/var/log/realsync.log';
const VERSION_FILE = '/usr/share/realsync/version';

function package_version() {
	let version = trim(readfile(VERSION_FILE) ?? '');

	if (version)
		return version;

	let control = readfile('/usr/lib/opkg/info/luci-app-realsync.control') ?? '';

	for (let line in split(control, '\n')) {
		if (substr(line, 0, 8) == 'Version:') {
			version = trim(substr(line, 8));
			if (version)
				return version;
		}
	}

	return 'unknown';
}

function read_state(section) {
	let result = {};
	let raw = readfile(`${STATE_DIR}/${section}.status`);

	if (!raw)
		return result;

	for (let line in split(raw, '\n')) {
		let pos = index(line, '=');
		if (pos > 0)
			result[substr(line, 0, pos)] = substr(line, pos + 1);
	}

	return result;
}

function worker_alive(state) {
	let pid = int(state?.worker_pid);

	if (!pid || pid <= 0)
		return false;

	return system(['kill', '-0', `${pid}`]) == 0;
}

function service_running() {
	let state = trim(readfile(`${STATE_DIR}/service.status`) ?? '');

	return state == 'running' || state == 'starting';
}

function task_list() {
	let uci = cursor();
	let tasks = [];

	uci.foreach('realsync', 'task', function(s) {
		let section = s['.name'];
		let state = read_state(section);
		let enabled = (s.enabled == '1');
		let pid = int(state?.worker_pid);
		let alive = enabled && worker_alive(state);

		push(tasks, {
			section: section,
			name: s.task_name ?? section,
			enabled: enabled,
			state: state.state ?? (enabled ? 'starting' : 'disabled'),
			running: alive,
			pid: (alive ? pid : null),

			schedule_type: s.schedule_type ?? 'interval',
			interval_minutes: int(s.interval_minutes) || 60,
			daily_time: s.daily_time ?? '03:00',
			weekdays: s.weekdays ?? '1,2,3,4,5',
			realtime_debounce: int(s.realtime_debounce) || 3,

			source_dir: s.source_dir ?? '',
			dest_dir: s.dest_dir ?? '',
			delete_files: (s.delete_files == '1'),
			existing_files: s.existing_files ?? 'overwrite',
			compare_method: (s.compare_method == 'size') ? 'size' : 'size_time',
			exclude: s.exclude ?? '',

			last_start: int(state.last_start) ?? 0,
			last_end: int(state.last_end) ?? 0,
			last_exit: (state.last_exit != null && state.last_exit != '') ? int(state.last_exit) : null,
			last_result: state.last_result ?? '',
			last_message: state.last_message ?? '',
			next_run: int(state.next_run) ?? 0
		});
	});

	return tasks;
}

function find_task(section) {
	let uci = cursor();
	let found = null;

	uci.foreach('realsync', 'task', function(s) {
		if (s['.name'] == section)
			found = s;
	});

	return found;
}

function valid_section(section) {
	return section != null && match(section, /^[A-Za-z0-9_]+$/) != null;
}

const methods = {
	status: {
		call: function() {
			let uci = cursor();
			let tasks = task_list();
			let instances = 0;

			for (let i = 0; i < length(tasks); i++)
				if (tasks[i].running)
					instances++;

			return {
				ok: true,
				version: package_version(),
				service: {
					running: service_running(),
					enabled: (uci.get('realsync', 'settings', 'enabled') ?? '1') == '1',
					instances: instances
				},
				tasks: tasks
			};
		}
	},

	run: {
		args: { section: 'section' },
		call: function(request) {
			let section = request.args?.section;

			if (!valid_section(section))
				return { ok: false, error: 'invalid section' };

			let task = find_task(section);
			if (!task)
				return { ok: false, error: 'task not found' };

			let state = read_state(section);
			if (!worker_alive(state))
				return { ok: false, error: 'worker not running' };

			// SIGUSR1 wakes both sleeping scheduler workers and real-time
			// workers blocked on the inotify FIFO.  The trigger file is kept
			// as a fallback for environments where the signal cannot be sent.
			let rc = system(['kill', '-USR1', `${state.worker_pid}`]);
			if (rc == 0)
				return { ok: true };

			let fd = open(`${STATE_DIR}/${section}.trigger`, 'w');
			if (!fd)
				return { ok: false, error: 'cannot create trigger' };

			fd.write('1\n');
			fd.close();

			return { ok: true };
		}
	},

	restart: {
		call: function() {
			let rc = system(['/etc/init.d/realsync', 'restart']);

			return { ok: (rc == 0), code: rc };
		}
	},

	log: {
		call: function() {
			let fd = popen(`tail -n 200 ${LOG_FILE} 2>/dev/null`);
			let text = '';

			if (fd) {
				text = fd.read('all') ?? '';
				fd.close();
			}

			return { ok: true, log: text };
		}
	},

	clear_log: {
		call: function() {
			let fd = open(LOG_FILE, 'w');

			if (!fd)
				return { ok: false, error: 'cannot open log' };

			fd.close();

			return { ok: true };
		}
	}
};

return { 'luci.realsync': methods };
