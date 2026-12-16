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
                    python3 -m venv ${VENV_DIR}
                    ${VENV_DIR}/bin/pip install --upgrade pip==24.3.1
                    ${VENV_DIR}/bin/pip install -r requirements.txt
                '''
            }
        }

        stage('Test & Coverage') {
            steps {
                sh '''
                    ${VENV_DIR}/bin/pytest \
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
                        sonar-scanner \
                            -Dproject.settings=sonar-project.properties \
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
                    docker compose up -d --no-deps --force-recreate app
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
