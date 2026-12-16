# DRAFT — LG U+ FaxClientNC 호스트 모듈용 컨테이너 골격 (모듈 ZIP 미포함)
# 빌드 시 proprietary FaxClientNC 배포본을 COPY 하거나 런타임 볼륨으로 마운트해야 합니다.

FROM eclipse-temurin:8-jre-jammy

WORKDIR /opt/lguplus-fax

# 예: unzip FaxClientNC_v2.5.0.zip → lib/, Fax.cfg, 실행 스크립트
# COPY FaxClientNC/ /opt/lguplus-fax/

RUN mkdir -p /data/lgfax-send /data/lgfax-logs

ENV LGFAX_AGENT_HOME=/opt/lguplus-fax \
    ATT_FILE_PATH=/data/lgfax-send

VOLUME ["/data/lgfax-send", "/data/lgfax-logs"]

# Fax.cfg 의 Relay ID/PW, db.url 등은 docker run -e 또는 시크릿으로 주입
# CMD ["bash", "-lc", "./start.sh"]

CMD ["sleep", "infinity"]