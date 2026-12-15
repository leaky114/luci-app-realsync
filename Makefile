#
# luci-app-realsync - scheduled rsync synchronization for OpenWrt 24.10+
#
# This package intentionally uses the modern LuCI JavaScript frontend and is
# not dependent on luci-compat or the legacy Lua CBI runtime.
#

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-realsync
PKG_VERSION:=1.0.10
PKG_RELEASE:=1

PKG_LICENSE:=MIT
PKG_LICENSE_FILES:=LICENSE
PKG_MAINTAINER:=Realsync contributors

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-realsync
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Realsync scheduled rsync synchronization
  PKGARCH:=all
  DEPENDS:=+luci-base +rpcd-mod-ucode +ucode-mod-fs +ucode-mod-uci +rsync +inotifywait +flock
endef

define Package/luci-app-realsync/description
  Multi-task rsync synchronization with interval, daily, weekly and
  real-time (inotify) schedules.  Includes a modern LuCI interface for
  task management, live status, logs and manual runs.
endef

define Package/luci-app-realsync/conffiles
/etc/config/realsync
endef

define Package/luci-app-realsync/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
if [ -x /etc/uci-defaults/95-luci-app-realsync ]; then
	/etc/uci-defaults/95-luci-app-realsync
fi
/etc/init.d/rpcd reload 2>/dev/null
exit 0
endef

define Package/luci-app-realsync/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/realsync stop 2>/dev/null
/etc/init.d/realsync disable 2>/dev/null
exit 0
endef

define Build/Compile
endef

define Package/luci-app-realsync/install
	$(INSTALL_DIR) $(1)
	$(CP) ./root/. $(1)/
	chmod 0755 $(1)/etc/init.d/realsync
	chmod 0755 $(1)/etc/uci-defaults/95-luci-app-realsync
	chmod 0755 $(1)/usr/sbin/realsync-worker
	chmod 0644 $(1)/etc/config/realsync
	chmod 0644 $(1)/usr/share/rpcd/ucode/realsync.uc
	chmod 0644 $(1)/www/luci-static/resources/view/realsync/config.js
	chmod 0644 $(1)/www/luci-static/resources/view/realsync/status.js
endef

$(eval $(call BuildPackage,luci-app-realsync))
