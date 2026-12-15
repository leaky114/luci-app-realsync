'use strict';

'require view';
'require form';
'require uci';
'require rpc';
'require ui';

var callRestart = rpc.declare({
	object: 'luci.realsync',
	method: 'restart',
	expect: {}
});

function validate_absolute(value) {
	if (value == null || value === '')
		return true;

	return value.charAt(0) === '/';
}

/*
 * A text field with a compact directory picker button.  The input stays the
 * real form control (so manual entry and validation keep working); the
 * built-in LuCI file browser is opened from the adjacent button and writes
 * the selected directory back into the input.
 */
function render_directory_widget(option, section_id, cfgvalue) {
	var value = (cfgvalue != null) ? cfgvalue : (option.default || '');
	var input = new ui.Textfield(value, {
		id: option.cbid(section_id),
		optional: option.optional || option.rmempty,
		datatype: option.datatype,
		placeholder: option.placeholder,
		validate: option.getValidator(section_id),
		disabled: (option.readonly != null) ? option.readonly : option.map.readonly
	}).render();

	// Do not stat the configured path here: a stale network/USB mount could
	// block the whole page while rendering.  The browser starts at "/" and
	// the visible input keeps the current value for manual editing.
	var picker = new ui.FileUpload('', {
		browser: false,
		directory_select: true,
		directory_create: false,
		show_hidden: true,
		enable_upload: false,
		enable_remove: false,
		enable_download: false,
		root_directory: '/'
	});

	return Promise.resolve(picker.render()).then(function(pickerNode) {
		var hidden = pickerNode.querySelector('input[type="hidden"]');
		var browserButton = pickerNode.querySelector('.open-file-browser');

		pickerNode.className = 'rs-dir-picker';
		pickerNode.style.display = '';

		if (browserButton)
			browserButton.style.display = 'none';

		if (hidden) {
			hidden.addEventListener('change', function() {
				if (hidden.value) {
					input.value = hidden.value;
					input.dispatchEvent(new Event('input', { bubbles: true }));
					input.dispatchEvent(new Event('change', { bubbles: true }));
				}
			});
		}

		var button = E('button', {
			'type': 'button',
			'class': 'btn cbi-button cbi-button-action rs-dir-pick',
			'title': _('Choose a folder'),
			'click': function(ev) {
				ev.preventDefault();

				// Start browsing at the path currently typed in the field.
				if (hidden)
					hidden.value = input.value;

				if (browserButton)
					browserButton.click();
			}
		}, [ _('Browse') ]);

		return E('div', { 'class': 'rs-dir-input' }, [ input, button, pickerNode ]);
	});
}

return view.extend({
	load: function() {
		return uci.load('realsync');
	},

	render: function() {
		var m, s, o;

		m = new form.Map('realsync', _('Realsync data synchronization'),
			_('Keep local directories in sync with rsync. Tasks can run on a fixed interval, at a daily or weekly time, in real time using inotify, or only when triggered manually.'));

		/*
		 * Global service settings
		 */
		s = m.section(form.TypedSection, 'globals', _('Global settings'));
		s.anonymous = true;
		s.addremove = false;

		o = s.option(form.Flag, 'enabled', _('Enable service'),
			_('When disabled, no synchronization worker is started.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.ListValue, 'log_level', _('Log level'),
			_('Messages below this level are not written to the log.'));
		o.value('error', _('Error'));
		o.value('warn', _('Warning'));
		o.value('info', _('Information'));
		o.value('debug', _('Debug'));
		o.default = 'info';

		o = s.option(form.Value, 'max_log_size', _('Maximum log size (bytes)'),
			_('The log is rotated once when it reaches this size.'));
		o.datatype = 'uinteger';
		o.default = '10485760';
		o.placeholder = '10485760';

		/*
		 * Synchronization tasks
		 */
		/*
		 * Task list: a table with one row per task.  The first eight options
		 * are visible inline; schedule details and advanced options open in
		 * the row's "More" dialog.
		 */
		s = m.section(form.GridSection, 'task', _('Synchronization tasks'));
		s.anonymous = true;
		s.addremove = true;
		s.nodescriptions = true;
		s.max_cols = 8;
		s.addbtntitle = _('Add task');

		o = s.option(form.Flag, 'enabled', _('Task enabled'));
		o.default = '1';
		o.rmempty = false;
		o.editable = true;

		o = s.option(form.Value, 'task_name', _('Task name'),
			_('A descriptive name used in status and log messages.'));
		o.rmempty = false;
		o.editable = true;

		o = s.option(form.Value, 'source_dir', _('Source directory'),
			_('Absolute path. The contents of this directory are copied.'));
		o.placeholder = '/mnt/data';
		o.rmempty = false;
		o.editable = true;
		o.validate = function(section_id, value) {
			if (value == null || value === '')
				return _('Please enter a source directory.');
			if (!validate_absolute(value))
				return _('The path must be absolute and start with "/".');
			return true;
		};
		o.renderWidget = function(section_id, option_index, cfgvalue) {
			return render_directory_widget(this, section_id, cfgvalue);
		};

		o = s.option(form.Value, 'dest_dir', _('Destination directory'),
			_('Absolute path. It is created automatically when missing.'));
		o.placeholder = '/mnt/backup/data';
		o.rmempty = false;
		o.editable = true;
		o.validate = function(section_id, value) {
			if (value == null || value === '')
				return _('Please enter a destination directory.');
			if (!validate_absolute(value))
				return _('The path must be absolute and start with "/".');
			return true;
		};
		o.renderWidget = function(section_id, option_index, cfgvalue) {
			return render_directory_widget(this, section_id, cfgvalue);
		};

		o = s.option(form.ListValue, 'schedule_type', _('Synchronization schedule'));
		o.value('interval', _('Fixed interval'));
		o.value('daily', _('Daily'));
		o.value('weekly', _('Weekly'));
		o.value('realtime', _('Real-time (inotify)'));
		o.value('manual', _('Manual only'));
		o.default = 'interval';
		o.rmempty = false;
		o.editable = true;
		o.textvalue = function(section_id) {
			var labels = {
				interval: _('Fixed interval'),
				daily: _('Daily'),
				weekly: _('Weekly'),
				realtime: _('Real-time (inotify)'),
				manual: _('Manual only')
			};
			var value = this.cfgvalue(section_id);
			return labels[value] || value || '—';
		};

		o = s.option(form.ListValue, 'existing_files', _('If a destination file already exists'),
			_('Choose whether files that already exist in the destination are overwritten or skipped. New files are copied in both modes.'));
		o.value('overwrite', _('Overwrite / update'));
		o.value('skip', _('Skip existing files'));
		o.default = 'overwrite';
		o.rmempty = false;
		o.editable = true;
		o.textvalue = function(section_id) {
			var labels = {
				overwrite: _('Overwrite / update'),
				skip: _('Skip existing files')
			};
			var value = this.cfgvalue(section_id);
			return labels[value] || value || '—';
		};

		o = s.option(form.ListValue, 'compare_method', _('File comparison method'),
			_('Only files with the same name are compared. Choose how to decide whether they are identical. With "Skip existing files" selected above, existing files are always skipped.'));
		o.value('size', _('Size'));
		o.value('size_time', _('Size + time'));
		o.default = 'size_time';
		o.rmempty = false;
		o.editable = true;
		o.textvalue = function(section_id) {
			var labels = {
				size: _('Size'),
				size_time: _('Size + time')
			};
			var value = this.cfgvalue(section_id);
			return labels[value] || value || '—';
		};

		o = s.option(form.Flag, 'delete_files', _('Mirror deletions'),
			_('Delete files in the destination that no longer exist in the source. Use with care.'));
		o.default = '0';
		o.rmempty = false;
		o.editable = true;

		/* Advanced options, shown in the row "More" dialog. */
		o = s.option(form.Value, 'interval_minutes', _('Interval (minutes)'),
			_('How often the synchronization runs.'));
		o.datatype = 'uinteger';
		o.default = '60';
		o.placeholder = '60';
		o.modalonly = true;
		o.depends('schedule_type', 'interval');
		o.validate = function(section_id, value) {
			var n = parseInt(value, 10);
			if (isNaN(n) || n < 1)
				return _('The interval must be at least 1 minute.');
			return true;
		};

		o = s.option(form.Value, 'daily_time', _('Time of day'),
			_('Local time in 24-hour HH:MM format.'));
		o.default = '03:00';
		o.placeholder = '03:00';
		o.modalonly = true;
		o.depends('schedule_type', 'daily');
		o.depends('schedule_type', 'weekly');
		o.validate = function(section_id, value) {
			if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value || ''))
				return _('Enter a valid time in HH:MM format, for example 03:30.');
			return true;
		};

		o = s.option(form.MultiValue, 'weekdays', _('Weekdays'),
			_('The task runs on the selected days of the week.'));
		o.value('1', _('Monday'));
		o.value('2', _('Tuesday'));
		o.value('3', _('Wednesday'));
		o.value('4', _('Thursday'));
		o.value('5', _('Friday'));
		o.value('6', _('Saturday'));
		o.value('7', _('Sunday'));
		o.default = '1,2,3,4,5';
		o.modalonly = true;
		o.depends('schedule_type', 'weekly');
		o.cfgvalue = function(section_id) {
			var value = this.super('cfgvalue', [section_id]) || '1,2,3,4,5';
			return value.split(',');
		};
		o.write = function(section_id, value) {
			return this.super('write', [section_id, L.toArray(value).join(',')]);
		};

		o = s.option(form.Value, 'realtime_debounce', _('Real-time debounce (seconds)'),
			_('Wait this long after a file change before starting rsync.'));
		o.datatype = 'uinteger';
		o.default = '3';
		o.placeholder = '3';
		o.modalonly = true;
		o.depends('schedule_type', 'realtime');
		o.validate = function(section_id, value) {
			var n = parseInt(value, 10);
			if (isNaN(n) || n < 1 || n > 60)
				return _('The debounce value must be between 1 and 60 seconds.');
			return true;
		};

		o = s.option(form.Flag, 'run_on_start', _('Run once when the service starts'),
			_('Perform an initial full synchronization immediately after the worker starts.'));
		o.default = '1';
		o.rmempty = false;
		o.modalonly = true;
		o.depends('schedule_type', 'interval');
		o.depends('schedule_type', 'daily');
		o.depends('schedule_type', 'weekly');
		o.depends('schedule_type', 'realtime');

		o = s.option(form.TextValue, 'exclude', _('Exclude patterns'),
			_('Optional comma-separated rsync exclude patterns, for example: *.tmp, cache/, .git/'));
		o.rows = 3;
		o.placeholder = '*.tmp, cache/, .git/';
		o.rmempty = true;
		o.modalonly = true;

		if (!document.getElementById('realsync-table-style')) {
			document.head.appendChild(E('style', { 'id': 'realsync-table-style' }, [
				'#cbi-realsync-task .cbi-section-table { table-layout: fixed !important; width: calc(100% - 40px) !important; max-width: calc(100% - 40px) !important; min-width: 0 !important; box-sizing: border-box !important; border-collapse: collapse !important; border-spacing: 0 !important; }',
				'#cbi-realsync-task .cbi-section-table th, #cbi-realsync-task .cbi-section-table td { box-sizing: border-box !important; padding-left: 6px !important; padding-right: 6px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(1) { width: 40px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(2) { width: 90px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(3) { width: 340px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(4) { width: 340px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(5) { width: 92px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(6) { width: 110px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(7) { width: 85px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(8) { width: 40px !important; }',
				'#cbi-realsync-task .cbi-section-table th:nth-child(9) { width: 100px !important; }',
				'#cbi-realsync-task .cbi-section-table td { vertical-align: middle; }',
				'#cbi-realsync-task .rs-dir-input { display: flex; align-items: center; gap: 4px; }',
				'#cbi-realsync-task .rs-dir-input > div:first-child { flex: 0 0 280px; width: 280px !important; min-width: 280px !important; max-width: 280px !important; }',
				'#cbi-realsync-task .rs-dir-input > div:first-child > input { width: 100% !important; }',
				'#cbi-realsync-task .rs-dir-pick { flex: 0 0 auto; min-width: 44px; padding: 0 8px; }',
				'#cbi-realsync-task .rs-dir-picker { position: relative; display: inline-block; width: 0; height: 0; }',
				'#cbi-realsync-task .rs-dir-picker .cbi-filebrowser { position: absolute; top: 100%; left: 0; z-index: 2000; min-width: 420px; max-width: 520px; max-height: 380px; overflow: auto; background: var(--background-color-high, #fff); box-shadow: 0 2px 8px rgba(0,0,0,.25); }',
				'#cbi-realsync-task td[data-name="schedule_type"] select { width: 80px !important; min-width: 80px !important; max-width: 80px !important; }'
			]));
		}

		return m.render();
	},

	/*
	 * LuCI saves UCI changes first and applies them afterwards.  The worker
	 * instances are created by the init script, so restart them once the new
	 * configuration has really been committed.
	 */
	handleSaveApply: function(ev, mode) {
		var onApplied = function() {
			document.removeEventListener('uci-applied', onApplied);

			callRestart().then(function(res) {
				if (!res || !res.ok)
					ui.addNotification(null, E('p', _('The configuration was applied, but the service could not be restarted.')), 'warning');
			}).catch(function() {
				ui.addNotification(null, E('p', _('The configuration was applied, but the service could not be restarted.')), 'warning');
			});
		};

		document.addEventListener('uci-applied', onApplied);

		return this.super('handleSaveApply', [ev, mode]);
	}
});
