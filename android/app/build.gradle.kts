plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

/** The number of the GitHub build. Android only installs an update when this goes up. */
val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

/*
 * Signing. Android installs an update only when it is signed with the same key as the app on the phone; with another
 * key he would have to uninstall first and would lose his trips. A private key must never be in the repository, so the
 * build machine (tools/ci/signing-key.sh) hands it over:
 *   1. best: from the repository secret GOLOCAL_KEYSTORE_B64 (the key store as base64);
 *   2. without that secret: a key that is made in the first build and kept in the GitHub cache between builds.
 * Way 2 is lost when the cache is lost (GitHub drops a cache that nobody used for 7 days; keep-key.yml prevents that).
 * On a normal computer neither is there and the usual debug key is used.
 */
val keyStore = System.getenv("GOLOCAL_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }?.let { file(it) }

android {
    namespace = "com.badshah.golocal"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.badshah.golocal"
        minSdk = 31
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (keyStore != null) {
            create("golocal") {
                storeFile = keyStore
                storePassword = System.getenv("GOLOCAL_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("GOLOCAL_KEY_ALIAS")
                keyPassword = System.getenv("GOLOCAL_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("golocal") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    testOptions {
        unitTests.all {
            it.systemProperty("golocal.seed", rootDir.resolve("../web/src/core/seed.json").path)
            it.testLogging { events("passed", "failed", "skipped") }
        }
    }
}

/** The first timetable is the same file that the web part uses. It becomes assets/seed.json. */
abstract class CopySeed : DefaultTask() {
    @get:InputFile
    abstract val seed: RegularFileProperty

    @get:OutputDirectory
    abstract val target: DirectoryProperty

    @TaskAction
    fun copy() {
        seed.get().asFile.copyTo(target.get().asFile.resolve("seed.json"), overwrite = true)
    }
}

/** Without the web part the app would open an empty screen, so better stop here. */
val checkWeb by tasks.registering {
    val page = layout.projectDirectory.file("src/main/assets/www/index.html").asFile
    doLast {
        if (!page.exists()) throw GradleException("The web part is missing. Run first: cd web && npm ci && npm run build")
    }
}

androidComponents {
    onVariants { variant ->
        val name = variant.name.replaceFirstChar { it.uppercase() }
        val copySeed = tasks.register<CopySeed>("copySeed$name") {
            seed.set(rootProject.layout.projectDirectory.file("../web/src/core/seed.json"))
            dependsOn(checkWeb)
        }
        variant.sources.assets?.addGeneratedSourceDirectory(copySeed, CopySeed::target)
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")

    testImplementation("junit:junit:4.13.2")

    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
}
