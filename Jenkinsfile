pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
    }

    environment {
        IMAGE_NAME = 'stockflow'
        IMAGE_TAG = "${env.BUILD_NUMBER}"
        VENV_DIR = '.venv'
        APP_URL = 'http://localhost:5000'
        PYTHON_BIN = '/c/Users/Tanushree M/AppData/Local/Programs/Python/Python312/python.exe'
        MSYS_NO_PATHCONV = '1'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Install Dependencies') {
            steps {
                sh '''
                    "${PYTHON_BIN}" -m venv ${VENV_DIR}
                    ${VENV_DIR}/Scripts/python.exe -m pip install --upgrade pip==24.3.1
                    ${VENV_DIR}/Scripts/python.exe -m pip install -r requirements.txt
                '''
            }
        }

        

        stage('Test & Coverage') {
            steps {
                sh '''
                    ${VENV_DIR}/Scripts/pytest.exe \
                        --cov=app \
                        --cov-report=term-missing \
                        --cov-report=xml:coverage.xml \
                        --cov-fail-under=80 \
                        --junitxml=test-results.xml \
                        tests/
                '''
            }
        }

        stage('SonarQube Analysis') {
            steps {
                withSonarQubeEnv('SonarQube') {
                    sh '''
                        rm -rf .pytest_cache .scannerwork
                        WIN_PWD=$(pwd -W)
                        docker run --rm \
                            -e SONAR_HOST_URL="http://host.docker.internal:9000" \
                            -e SONAR_TOKEN="${SONAR_AUTH_TOKEN}" \
                            -v "${WIN_PWD}:/usr/src" \
                            sonarsource/sonar-scanner-cli \
                            -Dproject.settings=sonar-project.properties \
                            -Dsonar.working.directory=/usr/src/.scannerwork \
                            -Dsonar.projectVersion=${IMAGE_TAG}
                    '''
                }
            }
        }

        
        stage('Quality Gate') {
            steps {
                timeout(time: 5, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Build Docker Image') {
            steps {
                sh '''
                    docker build -t ${IMAGE_NAME}:${IMAGE_TAG} -t ${IMAGE_NAME}:latest .
                '''
            }
        }

        stage('Deploy') {
            steps {
                sh '''
                    if [ ! -f .env ] && [ -f .env.example ]; then
                        cp .env.example .env
                    fi
                    docker compose up -d --force-recreate app
                '''
            }
        }

        stage('Smoke Test') {
            steps {
                sh '''
                    chmod +x scripts/smoke_test.sh
                    ./scripts/smoke_test.sh "${APP_URL}"
                '''
            }
        }
    }

    post {
        always {
            junit allowEmptyResults: true, testResults: 'test-results.xml'
            archiveArtifacts artifacts: 'coverage.xml,test-results.xml', allowEmptyArchive: true
        }
        cleanup {
            sh 'rm -rf ${VENV_DIR} .pytest_cache .coverage'
        }
    }
}