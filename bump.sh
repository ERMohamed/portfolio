#!/bin/sh
# Augmente le numéro de version des fichiers du site (à lancer avant chaque mise en ligne)
v=$(date +%s)
sed -i -E "s/\.js\?v=[0-9]+/.js?v=$v/g" foot/index.html
echo "version $v"
