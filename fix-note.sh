F=frontend/src/pages/SubjectDashboard.jsx
[ -f "$F" ] || F=src/pages/SubjectDashboard.jsx
[ -f "$F" ] || { echo "Hindi makita ang file. cd muna sa project folder."; exit 1; }
sed -i 's/const reason = item?\.reason || "";/const reason = item?.reason || item?.note || "";/' "$F"
grep -n 'const reason = item' "$F"
