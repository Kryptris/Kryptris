# Import-Fixtures

Die Dateien bilden die nativen Klartext-Exportstrukturen der unterstützten Hersteller ab; sämtliche Inhalte und Geheimnisse sind erfunden.

- `1password.csv`: `Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes`
- `lastpass.csv`: `url,username,password,extra,name,grouping,fav`
- `keepass.csv`: `Group,Title,Username,Password,URL,Notes`
- `chrome.csv`: `name,url,username,password,note`
- `edge.csv`: `name,url,username,password`
- `firefox.csv`: `url,username,password,httpRealm,formActionOrigin,guid,timeCreated,timeLastUsed,timePasswordChanged`
- `bitwarden.json`: unverschlüsselter JSON-Export mit `folders`, `items`, `login` und `fields`
- `proton-pass.json`: JSON-Export mit `vaults`, `items`, `data.metadata`, `data.content` und `data.extraFields`
- `dashlane-credentials.csv`: Dashlane-`credentials` mit `username`, `title`, `password`, `url`, `category` und `otpSecret`
- `nordpass.csv`: NordPass-CSV mit der vollstaendigen dokumentierten Spaltensignatur einschliesslich `totp` und `shared_folder`
- `roboform.csv`: RoboForm-CSV mit `Name`, `Url`, `Login`, `Pwd` und `Rf_fields`
- `generic-de-semikolon.csv`: deutscher Tabellen-Export in UTF-8 mit Byte Order Mark, Semikolon und Anführungszeichen; Spalten `Titel;Benutzername;Kennwort;Webseite;Notizen;Ordner;Schlagwörter;Einmalpasswort;Favorit`
- `generic-fr.csv`: französischer Export mit Byte Order Mark und Semikolon; Spalten `Nom d'utilisateur;Mot de passe;Site web;Notes`
- `excel-unicode-text-utf16le.csv`: CSV in UTF-16 LE mit Byte Order Mark, wie Excel „Unicode-Text“ speichert; prüft die Zeichenkodierung beim Einlesen

Generisches CSV und JSON werden separat mit expliziter Feldzuordnung getestet, weil sie bewusst keinem Herstellerformat folgen. Die beiden `generic-*`-Dateien prüfen die automatische Zuordnung deutscher und französischer Spaltennamen.
