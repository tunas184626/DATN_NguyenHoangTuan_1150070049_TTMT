@echo off
setlocal
pushd "%~dp0" || exit /b 1

(
  echo Dang cap nhat WebGIS tu GitHub...
  git pull --ff-only origin main
  if errorlevel 1 (
    echo Cap nhat that bai. Xem loi Git o tren roi chay lai file nay.
    popd
    pause
    exit /b 1
  )

  call npm.cmd run dev
  if errorlevel 1 (
    echo WebGIS chua khoi dong duoc. Xem dong loi o tren.
    popd
    pause
    exit /b 1
  )

  popd
  exit /b 0
)
