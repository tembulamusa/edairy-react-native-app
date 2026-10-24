@echo off
rem Push the eDairy feature branches (app, admin, API) to GitHub using your saved Git login.
set ROOT=C:\Users\ADMIN\Desktop\all\projects\edairy
echo ==^> Mobile app
git -C "C:\eDairyApp" push -u origin feature/member-self-service-cashouts
echo.
echo ==^> Admin frontend
git -C "%ROOT%\edairy-react-admin-frontend" push -u origin feature/member-cashout-settings
echo.
echo ==^> API
git -C "%ROOT%" push -u origin feature/member-self-service-pricing
echo.
echo Done. If a push asked for a login or failed, copy the messages to Claude.
pause
