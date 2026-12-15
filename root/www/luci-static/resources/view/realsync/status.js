'use strict';

'require view';
'require rpc';
'require ui';
'require dom';
'require poll';

var callStatus = rpc.declare({
	object: 'luci.realsync',
	method: 'status',
	expect: {}
});

var callRun = rpc.declare({
	object: 'luci.realsync',
	method: 'run',
	params: [ 'section' ],
	expect: {}
});

var callRestart = rpc.declare({
	object: 'luci.realsync',
	method: 'restart',
	expect: {}
});

var callLog = rpc.declare({
	object: 'luci.realsync',
	method: 'log',
	expect: {}
});

var callClearLog = rpc.declare({
	object: 'luci.realsync',
	method: 'clear_log',
	expect: {}
});

function format_time(epoch) {
	if (!epoch)
		return '—';

	return new Date(epoch * 1000).toLocaleString();
}

function schedule_text(task) {
	switch (task.schedule_type) {
	case 'manual':
		return _('Manual only');

	case 'interval':
		return _('Every %d minutes').format(task.interval_minutes || 60);

	case 'daily':
		return _('Daily at %s').format(task.daily_time || '03:00');

	case 'weekly':
		var names = {
			'1': _('Mon'), '2': _('Tue'), '3': _('Wed'), '4': _('Thu'),
			'5': _('Fri'), '6': _('Sat'), '7': _('Sun')
		};
		var days = (task.weekdays || '1,2,3,4,5').split(',').map(function(d) {
			return names[d] || d;
		}).join(', ');
		return _('Weekly on %s at %s').format(days, task.daily_time || '03:00');

	case 'realtime':
		return _('Real-time (inotify)');
	}

	return task.schedule_type || '—';
}

function state_text(task) {
	if (!task.enabled)
		return [ _('Disabled'), 'color:#888' ];

	if (!task.running)
		return [ _('Not running'), 'color:#c0392b' ];

	switch (task.state) {
	case 'running':
		return [ _('Syncing'), 'color:#2980b9;font-weight:bold' ];
	case 'waiting':
		return [ _('Waiting'), 'color:#27ae60' ];
	case 'watching':
		return [ _('Watching for changes'), 'color:#27ae60' ];
	case 'failed':
		return [ _('Retrying after error'), 'color:#c0392b' ];
	case 'stopped':
		return [ _('Stopped'), 'color:#888' ];
	default:
		return [ _('Starting'), 'color:#888' ];
	}
}

function result_text(task) {
	if (task.last_result === 'success')
		return [ _('Success'), 'color:#27ae60' ];
	if (task.last_result === 'failed')
		return [ _('Failed'), 'color:#c0392b' ];
	if (task.last_result === 'running')
		return [ _('Running'), 'color:#2980b9' ];

	return [ '—', 'color:#888' ];
}

return view.extend({
	load: function() {
		return Promise.all([
			L.resolveDefault(callStatus(), { service: {}, tasks: [] }),
			L.resolveDefault(callLog(), { log: '' })
		]);
	},

	render: function(data) {
		var self = this;
		var status = data[0] || {};
		var logtext = (data[1] && data[1].log) || '';

		this.statusNode = E('div', { 'class': 'cbi-section' });
		this.tableBody = E('tbody');
		this.logNode = E('pre', {
			'id': 'realsync-log',
			'style': 'width:100%;min-height:260px;max-height:520px;overflow:auto;background:#1e1e1e;color:#ddd;padding:12px;border-radius:4px;font-size:12px;line-height:1.45;white-space:pre-wrap;word-break:break-all;box-sizing:border-box'
		}, [ logtext || _('No log entries yet.') ]);

		this.renderServiceStatus(status);
		this.renderTasks(status.tasks || []);

		var view = E('div', {}, [
			E('h2', {}, [ _('Realsync status') ]),
			this.statusNode,
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Synchronization tasks') ]),
				E('div', { 'style': 'overflow-x:auto' }, [
					E('table', { 'class': 'table', 'style': 'width:100%;min-width:980px' }, [
						E('thead', {}, [
							E('tr', { 'class': 'tr table-titles' }, [
								E('th', { 'class': 'th' }, [ _('Task') ]),
								E('th', { 'class': 'th' }, [ _('Schedule') ]),
								E('th', { 'class': 'th' }, [ _('Status') ]),
								E('th', { 'class': 'th' }, [ _('Last result') ]),
								E('th', { 'class': 'th' }, [ _('Last sync') ]),
								E('th', { 'class': 'th' }, [ _('Next sync') ]),
								E('th', { 'class': 'th' }, [ _('Actions') ])
							])
						]),
						this.tableBody
					])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Log') ]),
				E('div', { 'class': 'cbi-page-actions', 'style': 'margin-bottom:10px' }, [
					E('button', {
						'class': 'cbi-button cbi-button-action',
						'click': ui.createHandlerFn(this, 'handleRefresh')
					}, [ _('Refresh') ]),
					' ',
					E('button', {
						'class': 'cbi-button cbi-button-reset',
						'click': ui.createHandlerFn(this, 'handleClearLog')
					}, [ _('Clear log') ])
				]),
				this.logNode
			])
		]);

		this.refresh(true);
		poll.add(L.bind(function() {
			this.refresh(false);
		}, this), 5);

		return view;
	},

	renderServiceStatus: function(status) {
		var service = status.service || {};
		var color = service.running ? '#27ae60' : '#c0392b';
		var text = service.running ? _('Running') : _('Stopped');

		dom.content(this.statusNode, [
			E('h3', {}, [ _('Service') ]),
			E('p', {}, [
				E('strong', {}, [ _('Status') + ': ' ]),
				E('span', { 'style': 'color:' + color + ';font-weight:bold' }, [ text ])
			]),
			E('p', {}, [
				E('strong', {}, [ _('Version') + ': ' ]),
				String(status.version || '—')
			]),
			E('p', {}, [
				E('strong', {}, [ _('Active task workers') + ': ' ]),
				String(service.instances || 0)
			]),
			E('div', { 'class': 'cbi-page-actions' }, [
				E('button', {
					'class': 'cbi-button cbi-button-apply',
					'click': ui.createHandlerFn(this, 'handleRestart')
				}, [ _('Restart service') ]),
				' ',
				E('a', {
					'class': 'cbi-button',
					'href': L.url('admin', 'services', 'realsync', 'config')
				}, [ _('Edit settings') ])
			])
		]);
	},

	renderTasks: function(tasks) {
		var rows = [];

		if (!tasks || tasks.length === 0) {
			rows.push(E('tr', { 'class': 'tr placeholder' }, [
				E('td', { 'class': 'td', 'colspan': 7 }, [ _('No synchronization tasks configured yet.') ])
			]));
		}
		else {
			tasks.forEach(L.bind(function(task) {
				var st = state_text(task);
				var res = result_text(task);
				var next = '—';

				if (task.schedule_type === 'manual')
					next = _('Manual');
				else if (task.schedule_type !== 'realtime')
					next = format_time(task.next_run);

				rows.push(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td', 'style': 'text-align:left' }, [
						E('strong', {}, [ task.name || task.section ]),
						E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:4px' },
							[ task.source_dir + ' → ' + task.dest_dir ]),
						task.last_message ? E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:2px' }, [ task.last_message ]) : ''
					]),
					E('td', { 'class': 'td' }, [ schedule_text(task) ]),
					E('td', { 'class': 'td' }, [ E('span', { 'style': st[1] }, [ st[0] ]) ]),
					E('td', { 'class': 'td' }, [ E('span', { 'style': res[1] }, [ res[0] ]) ]),
					E('td', { 'class': 'td' }, [ format_time(task.last_end) ]),
					E('td', { 'class': 'td' }, [ next ]),
					E('td', { 'class': 'td' }, [
						E('button', {
							'class': 'cbi-button cbi-button-action',
							'disabled': (!task.enabled || !task.running) ? '' : null,
							'click': ui.createHandlerFn(this, 'handleRun', task.section)
						}, [ _('Sync now') ])
					])
				]));
			}, this));
		}

		dom.content(this.tableBody, rows);
	},

	refresh: function(showNotification) {
		var self = this;

		return Promise.all([
			callStatus(),
			callLog()
		]).then(function(data) {
			var status = data[0] || {};
			var log = data[1] || {};

			self.renderServiceStatus(status);
			self.renderTasks(status.tasks || []);

			var text = log.log || _('No log entries yet.');
			if (self.logNode.textContent !== text) {
				var atBottom = (self.logNode.scrollTop + self.logNode.clientHeight) >= (self.logNode.scrollHeight - 24);
				self.logNode.textContent = text;
				if (atBottom)
					self.logNode.scrollTop = self.logNode.scrollHeight;
			}
		}).catch(function(err) {
			if (showNotification)
				ui.addNotification(null, E('p', [ _('Unable to read Realsync status: ') + err ]), 'danger');
		});
	},

	handleRun: function(section) {
		var self = this;

		return callRun(section).then(function(res) {
			if (!res || !res.ok) {
				ui.addNotification(null, E('p', [ _('Unable to start synchronization: ') + (res && res.error ? res.error : _('unknown error')) ]), 'danger');
				return;
			}

			ui.addNotification(null, E('p', [ _('Synchronization request submitted.') ]), 'info');
			window.setTimeout(function() { self.refresh(false); }, 1200);
		}).catch(function(err) {
			ui.addNotification(null, E('p', [ _('Unable to start synchronization: ') + err ]), 'danger');
		});
	},

	handleRestart: function() {
		var self = this;

		if (!confirm(_('Restart the Realsync service now?')))
			return;

		return callRestart().then(function(res) {
			if (!res || !res.ok) {
				ui.addNotification(null, E('p', [ _('Failed to restart the service.') ]), 'danger');
				return;
			}

			ui.addNotification(null, E('p', [ _('Service restarted.') ]), 'info');
			window.setTimeout(function() { self.refresh(false); }, 1200);
		}).catch(function(err) {
			ui.addNotification(null, E('p', [ _('Failed to restart the service: ') + err ]), 'danger');
		});
	},

	handleRefresh: function() {
		return this.refresh(true);
	},

	handleClearLog: function() {
		if (!confirm(_('Clear the Realsync log now?')))
			return;

		return callClearLog().then(function(res) {
			if (!res || !res.ok) {
				ui.addNotification(null, E('p', [ _('Failed to clear the log.') ]), 'danger');
				return;
			}

			ui.addNotification(null, E('p', [ _('Log cleared.') ]), 'info');
			return this.refresh(false);
		}.bind(this)).catch(function(err) {
			ui.addNotification(null, E('p', [ _('Failed to clear the log.') + ' ' + err ]), 'danger');
		});
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
