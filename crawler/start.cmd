@echo off
cd /d "%~dp0"
set "runtime=node"
if exist "bin\node.exe" set "runtime=bin\node.exe"
"%runtime%" dist\cli.js serve %*
