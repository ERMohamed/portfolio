#!/bin/sh
# Augmente le numéro de version des fichiers du site (à lancer avant chaque mise en ligne).
# Les applications déjà ouvertes lisent version.json et se rechargent toutes seules.
v=$(date +%s)
sed -i -E "s/\.js\?v=[0-9]+/.js?v=$v/g" foot/index.html
printf '{ "v": "%s" }\n' "$v" > foot/version.json
echo "version $v"
