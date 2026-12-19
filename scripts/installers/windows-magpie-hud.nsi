; 鹊楼 Magpie HUD 独立桌面版 Windows 安装程序（NSIS 3 · Unicode · 零管理员权限）
;
; 特性：
;   - 零 Node.js 运行时依赖：内置 Rust 原生桌面壳（magpie-hud-native.exe）+ 编译态单文件服务侧车（magpie-hud-server.exe）
;   - 默认安装至用户目录：$LOCALAPPDATA\Programs\MagpieHUD（无需 UAC 提权）
;   - 创建开始菜单快捷方式、桌面快捷方式与可选登录自启动项
;   - 卸载时优雅停止相关进程并保留用户个人数据目录（%USERPROFILE%\.magpie-agents）
;
; 编译命令示例（由 scripts/build-standalone.mjs 或 GitHub Actions 调用）：
;   makensis /DAPP_VERSION=0.4.1 /DAPP_ARCH=x64 /DSOURCE_DIR=path\to\portable /DOUT_FILE=path\to\MagpieHUD-Setup-0.4.1-win32-x64.exe scripts\installers\windows-magpie-hud.nsi

Unicode True
RequestExecutionLevel user

!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "0.4.1"
!endif
!ifndef APP_ARCH
  !define APP_ARCH "x64"
!endif
!ifndef SOURCE_DIR
  !error "SOURCE_DIR must be defined via /DSOURCE_DIR=..."
!endif
!ifndef OUT_FILE
  !define OUT_FILE "MagpieHUD-Setup-${APP_VERSION}-win32-${APP_ARCH}.exe"
!endif

!define APP_NAME "Magpie HUD (鹊楼)"
!define APP_PUBLISHER "鸿枫 (hongmaple)"
!define APP_URL "https://scale-os.hongmaple.top/"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MagpieHUD"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\MagpieHUD"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
BrandingText "${APP_NAME} · ${APP_PUBLISHER}"
ShowInstDetails show
ShowUnInstDetails show

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\magpie-hud-native.exe"
!define MUI_FINISHPAGE_RUN_TEXT "立即启动鹊楼桌面 HUD"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Section "鹊楼核心程序 (必需)" SecCore
  SectionIn RO

  ; 覆盖升级前先优雅结束正在运行的旧版本进程
  nsExec::ExecToLog 'taskkill /F /IM magpie-hud-native.exe'
  nsExec::ExecToLog 'taskkill /F /IM magpie-hud-server.exe'

  SetOutPath "$INSTDIR"
  File /r "${SOURCE_DIR}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; 开始菜单快捷方式
  CreateDirectory "$SMPROGRAMS\Magpie HUD"
  CreateShortcut "$SMPROGRAMS\Magpie HUD\Magpie HUD (鹊楼).lnk" "$INSTDIR\magpie-hud-native.exe" "" "$INSTDIR\magpie-hud-native.exe" 0
  CreateShortcut "$SMPROGRAMS\Magpie HUD\卸载 Magpie HUD.lnk" "$INSTDIR\Uninstall.exe"

  ; 写入用户级卸载注册表项（控制面板 / 设置 -> 应用可见）
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "URLInfoAbout" "${APP_URL}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "创建桌面快捷方式" SecDesktop
  CreateShortcut "$DESKTOP\Magpie HUD (鹊楼).lnk" "$INSTDIR\magpie-hud-native.exe" "" "$INSTDIR\magpie-hud-native.exe" 0
SectionEnd

Section /o "开机自动启动鹊楼 HUD" SecAutoStart
  WriteRegStr HKCU "${RUN_KEY}" "MagpieHUD" '"$INSTDIR\magpie-hud-native.exe"'
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /F /IM magpie-hud-native.exe'
  nsExec::ExecToLog 'taskkill /F /IM magpie-hud-server.exe'

  Delete "$DESKTOP\Magpie HUD (鹊楼).lnk"
  RMDir /r "$SMPROGRAMS\Magpie HUD"
  DeleteRegValue HKCU "${RUN_KEY}" "MagpieHUD"
  DeleteRegKey HKCU "${UNINST_KEY}"

  ; 清理程序安装目录（绝不删除 %USERPROFILE%\.magpie-agents 个人数据与设置）
  RMDir /r "$INSTDIR"
SectionEnd
